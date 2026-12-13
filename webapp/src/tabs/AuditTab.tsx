import { api, type AuditEntry } from '../api';
import { Empty, ErrorState, Loading, Row, Section } from '../components/ui';
import { formatDateTime, useAsync } from '../hooks';
import type { ChatContext } from '../screens/ChatScreen';

export const ACTION_LABELS: Record<string, string> = {
  'settings.update': 'Изменил настройки',
  'settings.reset': 'Сбросил настройки',
  'chat.pause': 'Поставил на паузу',
  'chat.resume': 'Снял паузу',
  'chat.enable': 'Включил бота',
  'chat.disable': 'Выключил бота',
  'chat.forget': 'Удалил чат',
  'persona.create': 'Создал персону',
  'persona.update': 'Изменил персону',
  'persona.delete': 'Удалил персону',
  'panel.say': 'Написал от имени бота',
  'panel.roast': 'Заказал прожарку',
  'panel.discussion': 'Запустил спор',
  'panel.sticker': 'Отправил стикер',
  'schedule.run': 'Запустил задачу по расписанию',
  'memory.update': 'Изменил память о участнике',
};

export function AuditList({ entries }: { entries: AuditEntry[] }) {
  if (!entries.length) return <Empty icon="📜">Записей пока нет</Empty>;
  return (
    <>
      {entries.map(entry => (
        <Row
          key={entry.id}
          title={
            <>
              <b>{entry.actorName}</b> · {ACTION_LABELS[entry.action] ?? entry.action}
            </>
          }
          hint={[entry.details, formatDateTime(entry.createdAt)].filter(Boolean).join(' · ')}
        />
      ))}
    </>
  );
}

export function AuditTab({ ctx }: { ctx: ChatContext }) {
  const audit = useAsync(() => api.audit(ctx.chatId), [ctx.chatId]);
  if (audit.loading && !audit.data) return <Loading />;
  if (audit.error || !audit.data) return <ErrorState message={audit.error ?? 'Нет данных'} onRetry={audit.reload} />;
  return (
    <Section title="Журнал действий" footer="Последние 100 действий администраторов в этом чате.">
      <AuditList entries={audit.data} />
    </Section>
  );
}
