import { api, type ActivityStats } from '../api';
import { Empty, ErrorState, Loading, Row, Section } from '../components/ui';
import { useAsync } from '../hooks';
import type { ChatContext } from '../screens/ChatScreen';

export const KIND_LABELS: Record<string, string> = {
  mention: 'Упоминания',
  reply: 'Ответы на реплаи',
  random: 'Случайные вбросы',
  keyword: 'Ключевые слова',
  discussion: 'Споры',
  idle_revive: 'Оживление тишины',
  join: 'Новички',
  leave: 'Ушедшие',
  roast: 'Прожарки',
  verdict: 'Вердикты',
  ask: 'Вопросы',
  battle: 'Баттлы',
  rate: 'Оценки',
  clown: 'Клоун дня',
  whoami: '«Что ты обо мне знаешь»',
  morning_roast: 'Утренняя прожарка',
  daily_summary: 'Итоги дня',
  weekly_nomination: 'Номинация недели',
  sticker: 'Стикеры и гифки',
  moderation: 'Модерация',
  memory: 'Обновление памяти',
  reaction: 'Реакции',
  preview: 'Тесты в панели',
  manual: 'Ручные сообщения',
};

export function DayBars({ stats }: { stats: ActivityStats }) {
  const max = Math.max(1, ...stats.byDay.map(day => day.count));
  if (!stats.byDay.length) return <Empty icon="📭">Пока пусто</Empty>;
  return (
    <div className="row" style={{ display: 'block' }}>
      <div className="bars" role="img" aria-label="Сообщения бота по дням">
        {stats.byDay.map(day => (
          <div key={day.day} title={`${day.day}: ${day.count}`}>
            <span>{day.count}</span>
            <span className="bar" style={{ height: `${(day.count / max) * 70}%` }} />
            <span>{day.day.slice(8)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export const formatUsd = (value: number) => (value === 0 ? '$0' : value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`);

export const formatTokens = (value: number) =>
  value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : value >= 1000 ? `${(value / 1000).toFixed(1)}K` : String(value);

function HourBars({ hours }: { hours: { hour: number; count: number }[] }) {
  const max = Math.max(1, ...hours.map(item => item.count));
  if (!hours.some(item => item.count)) return <Empty icon="📭">Пока пусто</Empty>;
  return (
    <div className="row" style={{ display: 'block' }}>
      <div className="bars" role="img" aria-label="Сообщения участников по часам" style={{ gap: 2 }}>
        {hours.map(item => (
          <div key={item.hour} title={`${item.hour}:00 — ${item.count}`}>
            <span className="bar" style={{ height: `${(item.count / max) * 80}%` }} />
            <span>{item.hour % 3 === 0 ? item.hour : ''}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function KindBreakdown({ stats }: { stats: ActivityStats }) {
  const entries = Object.entries(stats.byKind).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return <Empty icon="📭">Пока пусто</Empty>;
  return (
    <>
      {entries.map(([kind, count]) => (
        <Row key={kind} title={KIND_LABELS[kind] ?? kind} value={count} />
      ))}
    </>
  );
}

export function StatsTab({ ctx }: { ctx: ChatContext }) {
  const stats = useAsync(() => api.stats(ctx.chatId), [ctx.chatId]);
  if (stats.loading && !stats.data) return <Loading />;
  if (stats.error || !stats.data) return <ErrorState message={stats.error ?? 'Нет данных'} onRetry={stats.reload} />;
  const s = stats.data;
  const failureRate = s.week.total ? Math.round((s.week.failed / s.week.total) * 100) : 0;

  return (
    <>
      <div className="kpis">
        <div className="kpi">
          <strong>
            {s.messagesToday}
            {s.dailyLimit ? <span> / {s.dailyLimit}</span> : null}
          </strong>
          <span>сообщений сегодня</span>
        </div>
        <div className="kpi">
          <strong>{s.membersTracked}</strong>
          <span>участников знает</span>
        </div>
        <div className="kpi">
          <strong>{s.week.avgLatencyMs ? `${(s.week.avgLatencyMs / 1000).toFixed(1)} с` : '—'}</strong>
          <span>среднее время ответа</span>
        </div>
        <div className="kpi">
          <strong>{failureRate}%</strong>
          <span>ошибок за неделю</span>
        </div>
        <div className="kpi">
          <strong>
            {formatUsd(s.spentThisMonthUsd)}
            {s.monthlyBudgetUsd ? <span> / ${s.monthlyBudgetUsd}</span> : null}
          </strong>
          <span>потрачено в этом месяце</span>
        </div>
        <div className="kpi">
          <strong>{formatTokens(s.month.promptTokens + s.month.completionTokens)}</strong>
          <span>токенов за 30 дней</span>
        </div>
      </div>

      <Section title="Сообщения бота за 7 дней">
        <DayBars stats={s.week} />
      </Section>

      <Section title="Активность чата по часам" footer="Сообщения участников за 30 дней, по времени чата.">
        <HourBars hours={s.byHour} />
      </Section>

      <Section title="За 30 дней по типам">
        <KindBreakdown stats={s.month} />
      </Section>

      <Section title="Самые болтливые">
        {s.topTalkers.length ? (
          s.topTalkers.map((member, index) => (
            <Row
              key={member.userId}
              icon={<span className="avatar">{['🥇', '🥈', '🥉'][index] ?? index + 1}</span>}
              title={member.displayName}
              hint={member.username ? `@${member.username}` : undefined}
              value={member.messageCount}
            />
          ))
        ) : (
          <Empty icon="🦗">Тишина</Empty>
        )}
      </Section>

      <Section title="Самые прожаренные" footer="Кого бот подкалывал чаще всех за 30 дней.">
        {s.mostRoasted.length ? (
          s.mostRoasted.map((member, index) => (
            <Row
              key={member.userId}
              icon={<span className="avatar">{['🔥', '🌶', '🥵'][index] ?? index + 1}</span>}
              title={member.displayName}
              hint={member.username ? `@${member.username}` : undefined}
              value={member.roastCount}
            />
          ))
        ) : (
          <Empty icon="🧊">Пока никого не жарили</Empty>
        )}
      </Section>
    </>
  );
}
