import { api } from '../api';
import { Empty, ErrorState, Loading, Row, Section } from '../components/ui';
import { formatDateTime, useAsync } from '../hooks';
import type { ChatContext } from '../screens/ChatScreen';
import { KIND_LABELS } from './StatsTab';

export const REASON_LABELS: Record<string, { label: string; hint: string }> = {
  chat_inactive: { label: 'Бот не в чате', hint: 'Бота удалили из группы' },
  disabled: { label: 'Бот выключен', hint: 'Включите на вкладке «Основное»' },
  paused: { label: 'Пауза', hint: 'Снимите паузу на вкладке «Основное» или командой /resume' },
  quiet_hours: { label: 'Тихие часы', hint: 'Настраиваются на вкладке «Лимиты»' },
  immune: { label: 'Участник под защитой', hint: 'Бот не трогает его без прямого обращения' },
  daily_limit: { label: 'Суточный лимит', hint: 'Поднимите лимит на вкладке «Лимиты»' },
  budget: { label: 'Месячный бюджет', hint: 'Бюджет исчерпан, увеличьте его на вкладке «Лимиты»' },
  global_cooldown: { label: 'Общая пауза между сообщениями', hint: 'Бот недавно уже писал' },
  trigger_cooldown: { label: 'Пауза триггера', hint: 'Этот тип ответа недавно уже срабатывал' },
  user_cooldown: { label: 'Пауза для участника', hint: 'Участник недавно уже получал ответ' },
  no_rights: { label: 'Не хватает прав', hint: 'Бот не смог удалить сообщение или замьютить: сделайте его админом' },
};

const TRIGGER_LABELS: Record<string, string> = { ...KIND_LABELS, moderation: 'Модерация' };

function Check(props: { ok: boolean; title: string; hint: string }) {
  return <Row icon={<span className="avatar">{props.ok ? '✅' : '⚠️'}</span>} title={props.title} hint={props.ok ? undefined : props.hint} />;
}

export function DiagnosticsTab({ ctx }: { ctx: ChatContext }) {
  const diagnostics = useAsync(() => api.diagnostics(ctx.chatId), [ctx.chatId]);
  if (diagnostics.loading && !diagnostics.data) return <Loading />;
  if (diagnostics.error || !diagnostics.data) return <ErrorState message={diagnostics.error ?? 'Нет данных'} onRetry={diagnostics.reload} />;
  const { permissions, permissionsError, decisions, counts } = diagnostics.data;
  const sortedCounts = Object.entries(counts).sort((a, b) => b[1] - a[1]);

  return (
    <>
      <Section title="Права бота">
        {permissions ? (
          <>
            <Check
              ok={permissions.seesAllMessages}
              title="Видит все сообщения"
              hint="Бот видит только команды и упоминания. Сделайте его админом или отключите privacy mode в @BotFather."
            />
            <Check ok={permissions.isAdmin} title="Администратор чата" hint="Нужно для встреч, проводов в больших группах и модерации." />
            <Check ok={permissions.canDeleteMessages} title="Может удалять сообщения" hint="Нужно для фильтра ссылок и антифлуда." />
            <Check ok={permissions.canRestrictMembers} title="Может мьютить" hint="Нужно для антифлуда с мьютом." />
          </>
        ) : (
          <Row title="Не удалось проверить права" hint={permissionsError ?? undefined} />
        )}
      </Section>

      <Section title="Почему бот молчал" footer="Счётчики с момента последнего перезапуска бота. Случайные «не повезло» по шансу не учитываются.">
        {sortedCounts.length ? (
          sortedCounts.map(([reason, count]) => (
            <Row key={reason} title={REASON_LABELS[reason]?.label ?? reason} hint={REASON_LABELS[reason]?.hint} value={count} />
          ))
        ) : (
          <Empty icon="✨">Бот ни разу не промолчал без причины</Empty>
        )}
      </Section>

      <Section title="Последние случаи">
        {decisions.length ? (
          decisions.slice(0, 40).map((entry, index) => (
            <Row
              key={`${entry.at}-${index}`}
              title={`${TRIGGER_LABELS[entry.trigger] ?? entry.trigger}: ${REASON_LABELS[entry.reason]?.label ?? entry.reason}`}
              hint={formatDateTime(entry.at)}
            />
          ))
        ) : (
          <Empty icon="📭">Пусто</Empty>
        )}
      </Section>

      <button className="btn secondary block" style={{ marginBottom: 20 }} onClick={diagnostics.reload}>
        Обновить
      </button>
    </>
  );
}
