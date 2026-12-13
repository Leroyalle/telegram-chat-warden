import type { Chat } from '../../domain/chat/chat.js';
import type { JobRunRepository } from '../../domain/jobs/job-runs.js';
import { displayName } from '../../domain/member/member.js';
import type { MemberRepository } from '../../domain/member/member.repository.js';
import type { ScheduledTrigger } from '../../domain/policy/response-policy.js';
import { pickVictim } from '../../domain/policy/victim-picker.js';
import type { GenerationTask, LeaderboardLine } from '../../domain/prompt/prompt-composer.js';
import type { ActivityRepository } from '../../domain/activity/activity.repository.js';
import type { MessageStatsRepository } from '../../domain/stats/message-stats.js';
import { DomainError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import { DAY, parseClock, startOfZonedDay, zonedDayKey, zonedMinuteOfDay, zonedWeekday } from '../../shared/time.js';
import type { ChatHistory } from '../state/chat-history.js';
import type { Actor } from './actor.js';
import type { AuditService } from './audit.service.js';
import type { ChatService } from './chat.service.js';
import type { SpeakerService } from './speaker.service.js';

export const SCHEDULED_JOBS: readonly ScheduledTrigger[] = ['morning_roast', 'daily_summary', 'weekly_nomination'];

/** A job still fires if the bot was down at the exact minute, but not hours later. */
const CATCH_UP_MINUTES = 30;
const LEADERBOARD_SIZE = 5;

export type JobResult = { status: 'sent'; text: string } | { status: 'skipped'; reason: string };

/** Posts the recurring shows: morning roast, daily summary, weekly nomination. */
export class SchedulerService {
  constructor(
    private readonly chats: ChatService,
    private readonly members: MemberRepository,
    private readonly messageStats: MessageStatsRepository,
    private readonly activity: ActivityRepository,
    private readonly speaker: SpeakerService,
    private readonly jobs: JobRunRepository,
    private readonly history: ChatHistory,
    private readonly audit: AuditService,
    private readonly logger: Logger,
    private readonly now: () => number,
    private readonly random: () => number = Math.random,
  ) {}

  async tick(): Promise<void> {
    const now = this.now();
    for (const chat of this.chats.listActive()) {
      for (const job of SCHEDULED_JOBS) {
        if (!this.isDue(chat, job, now)) continue;
        const runKey = zonedDayKey(now, chat.settings.limits.timezone);
        if (!this.jobs.claim(chat.id, job, runKey, now)) continue;
        if (!this.speaker.isAllowed(chat, job, null)) continue;
        try {
          const result = await this.execute(chat, job);
          this.logger.info({ chatId: chat.id, job, status: result.status }, 'Scheduled job finished');
        } catch (error) {
          this.logger.error({ err: error, chatId: chat.id, job }, 'Scheduled job failed');
        }
      }
    }
  }

  /** Runs a job right away from the panel, regardless of its schedule. */
  async runNow(chat: Chat, job: ScheduledTrigger, actor: Actor): Promise<string> {
    if (chat.status !== 'active') throw new DomainError('Бот не состоит в этом чате', 'chat_inactive');
    const result = await this.execute(chat, job);
    if (result.status === 'skipped') throw new DomainError(result.reason, 'job_skipped');
    this.audit.log(actor, chat.id, 'schedule.run', job);
    return result.text;
  }

  private isDue(chat: Chat, job: ScheduledTrigger, now: number): boolean {
    const { schedule, limits } = chat.settings;
    const config =
      job === 'morning_roast' ? schedule.morningRoast : job === 'daily_summary' ? schedule.dailySummary : schedule.weeklyNomination;
    if (!config.enabled) return false;
    if (job === 'weekly_nomination' && zonedWeekday(now, limits.timezone) !== schedule.weeklyNomination.weekday) return false;
    const minutesLate = zonedMinuteOfDay(now, limits.timezone) - parseClock(config.time);
    return minutesLate >= 0 && minutesLate < CATCH_UP_MINUTES;
  }

  private async execute(chat: Chat, job: ScheduledTrigger): Promise<JobResult> {
    const built = this.buildTask(chat, job);
    if (typeof built === 'string') return { status: 'skipped', reason: built };
    const outcome = await this.speaker.speak(chat, { trigger: job, userId: null, subjectId: built.subjectId, task: built.task });
    return outcome.status === 'sent'
      ? { status: 'sent', text: outcome.text }
      : { status: 'skipped', reason: outcome.status === 'busy' ? 'Бот занят, попробуйте ещё раз' : 'Модель не ответила' };
  }

  private buildTask(chat: Chat, job: ScheduledTrigger): { task: GenerationTask; subjectId: number | null } | string {
    const now = this.now();
    const timezone = chat.settings.limits.timezone;
    const today = zonedDayKey(now, timezone);

    if (job === 'morning_roast') {
      const recent = this.messageStats.activeUsers(chat.id, zonedDayKey(now - 3 * DAY, timezone));
      const victimId = pickVictim(recent.filter(id => !this.members.find(chat.id, id)?.leftAt), chat.settings, this.random);
      const victim = victimId === null ? null : this.members.find(chat.id, victimId);
      if (!victim) return 'Некого жарить: за последние дни в чате никто не писал';
      const name = displayName(victim);
      return {
        subjectId: victim.userId,
        task: {
          kind: 'morning_roast',
          name: victim.username ? `${name} (@${victim.username})` : name,
          recentMessages: this.history.recentByUser(chat.id, victim.userId, 3).map(entry => entry.text),
        },
      };
    }

    if (job === 'daily_summary') {
      return {
        subjectId: null,
        task: {
          kind: 'daily_summary',
          leaderboard: this.leaderboard(chat, today, today),
          botMessages: this.activity.countMessagesSince(chat.id, startOfZonedDay(now, timezone)),
        },
      };
    }

    const weekAgo = zonedDayKey(now - 6 * DAY, timezone);
    const leaderboard = this.leaderboard(chat, weekAgo, today);
    const top = this.messageStats.topUsers(chat.id, weekAgo, today, 1)[0];
    if (!top || !leaderboard.length) return 'За неделю в чате никто не писал';
    const winner = this.members.find(chat.id, top.userId);
    return {
      subjectId: top.userId,
      task: {
        kind: 'weekly_nomination',
        title: chat.settings.schedule.weeklyNomination.title,
        winner: winner ? displayName(winner) : leaderboard[0].name,
        leaderboard,
      },
    };
  }

  private leaderboard(chat: Chat, fromDay: string, toDay: string): LeaderboardLine[] {
    return this.messageStats.topUsers(chat.id, fromDay, toDay, LEADERBOARD_SIZE).map(row => {
      const member = this.members.find(chat.id, row.userId);
      return { name: member ? displayName(member) : `ID ${row.userId}`, count: row.count };
    });
  }
}
