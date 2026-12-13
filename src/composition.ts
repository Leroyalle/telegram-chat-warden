import type { DatabaseSync } from 'node:sqlite';
import type { ChatGateway } from './application/ports/chat-gateway.port.js';
import type { LanguageModel } from './application/ports/language-model.port.js';
import { AccessService } from './application/services/access.service.js';
import { AuditService } from './application/services/audit.service.js';
import { ChatService } from './application/services/chat.service.js';
import { GamesService } from './application/services/games.service.js';
import { MemoryService } from './application/services/memory.service.js';
import { ModerationService } from './application/services/moderation.service.js';
import { NotifierService } from './application/services/notifier.service.js';
import { PanelService } from './application/services/panel.service.js';
import { PersonaService } from './application/services/persona.service.js';
import { ReplyGenerator } from './application/services/reply-generator.js';
import { ResponderService } from './application/services/responder.service.js';
import { SchedulerService } from './application/services/scheduler.service.js';
import { SpeakerService } from './application/services/speaker.service.js';
import { ChatHistory } from './application/state/chat-history.js';
import { CooldownTracker } from './application/state/cooldown-tracker.js';
import { DecisionLog } from './application/state/decision-log.js';
import { SqliteActivityRepository } from './infrastructure/db/repositories/sqlite-activity.repository.js';
import { SqliteAuditRepository } from './infrastructure/db/repositories/sqlite-audit.repository.js';
import { SqliteBotUserRepository } from './infrastructure/db/repositories/sqlite-bot-user.repository.js';
import { SqliteChatRepository } from './infrastructure/db/repositories/sqlite-chat.repository.js';
import { SqliteJobRunRepository } from './infrastructure/db/repositories/sqlite-job-run.repository.js';
import { SqliteMemberNoteRepository } from './infrastructure/db/repositories/sqlite-member-note.repository.js';
import { SqliteMemberRepository } from './infrastructure/db/repositories/sqlite-member.repository.js';
import { SqliteMessageStatsRepository } from './infrastructure/db/repositories/sqlite-message-stats.repository.js';
import { SqlitePersonaRepository } from './infrastructure/db/repositories/sqlite-persona.repository.js';
import type { Logger } from './shared/logger.js';

export interface ApplicationDeps {
  db: DatabaseSync;
  gateway: ChatGateway;
  llm: LanguageModel;
  superAdminIds: readonly number[];
  logger: Logger;
  now: () => number;
  random?: () => number;
}

/** Wires repositories and services together; shared by the server, tests and dev tooling. */
export function createApplication(deps: ApplicationDeps) {
  const { db, gateway, llm, logger, now } = deps;
  const random = deps.random ?? Math.random;

  const repositories = {
    chats: new SqliteChatRepository(db, logger),
    personas: new SqlitePersonaRepository(db),
    members: new SqliteMemberRepository(db),
    activity: new SqliteActivityRepository(db),
    audit: new SqliteAuditRepository(db),
    notes: new SqliteMemberNoteRepository(db),
    messageStats: new SqliteMessageStatsRepository(db),
    jobs: new SqliteJobRunRepository(db),
    botUsers: new SqliteBotUserRepository(db),
  };

  const cooldowns = new CooldownTracker();
  const history = new ChatHistory();
  const decisions = new DecisionLog();

  const audit = new AuditService(repositories.audit, now);
  const personas = new PersonaService(repositories.personas, audit);
  const chats = new ChatService(repositories.chats, personas, audit, now);
  const access = new AccessService(deps.superAdminIds, chats, gateway, logger);
  const notifier = new NotifierService(deps.superAdminIds, gateway, repositories.botUsers, repositories.jobs, logger, now);
  const generator = new ReplyGenerator(llm, repositories.activity, notifier, logger, now);
  const speaker = new SpeakerService(
    personas,
    repositories.activity,
    repositories.notes,
    generator,
    gateway,
    cooldowns,
    history,
    decisions,
    notifier,
    logger,
    now,
    random,
  );
  const memory = new MemoryService(llm, repositories.notes, repositories.activity, history, audit, logger, now);
  const moderation = new ModerationService(gateway, access, repositories.activity, decisions, logger, now, random);
  const responder = new ResponderService(
    chats,
    repositories.members,
    repositories.messageStats,
    speaker,
    memory,
    moderation,
    cooldowns,
    history,
    decisions,
    logger,
    now,
    random,
  );
  const games = new GamesService(
    chats,
    repositories.members,
    repositories.messageStats,
    speaker,
    memory,
    repositories.jobs,
    gateway,
    llm,
    history,
    logger,
    now,
    random,
  );
  const scheduler = new SchedulerService(
    chats,
    repositories.members,
    repositories.messageStats,
    repositories.activity,
    speaker,
    repositories.jobs,
    history,
    audit,
    logger,
    now,
    random,
  );
  const panel = new PanelService(
    personas,
    repositories.members,
    repositories.activity,
    repositories.messageStats,
    generator,
    speaker,
    gateway,
    decisions,
    audit,
    logger,
    now,
    random,
  );

  return {
    repositories,
    state: { cooldowns, history, decisions },
    audit,
    personas,
    chats,
    access,
    notifier,
    speaker,
    memory,
    moderation,
    responder,
    games,
    scheduler,
    panel,
  };
}

export type Application = ReturnType<typeof createApplication>;
