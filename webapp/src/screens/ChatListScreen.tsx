import type { Session } from '../App';
import { api, type ChatSummary } from '../api';
import { Empty, ErrorState, Loading, Row, Section } from '../components/ui';
import { useAsync } from '../hooks';

export function chatStatus(chat: ChatSummary): { label: string; tone: 'ok' | 'warn' | 'off' } {
  if (chat.status === 'left') return { label: 'Удалён из чата', tone: 'off' };
  if (!chat.enabled) return { label: 'Выключен', tone: 'off' };
  if (chat.pausedUntil) return { label: 'Пауза', tone: 'warn' };
  return { label: 'Работает', tone: 'ok' };
}

export function ChatListScreen(props: {
  session: Session;
  onOpenChat: (chatId: number) => void;
  onOpenGlobal: () => void;
}) {
  const chats = useAsync(() => api.chats(), []);
  const { me } = props.session;

  if (chats.loading && !chats.data) return <Loading />;
  if (chats.error || !chats.data) return <ErrorState message={chats.error ?? 'Нет данных'} onRetry={chats.reload} />;

  const active = chats.data.filter(chat => chat.status === 'active');
  const left = chats.data.filter(chat => chat.status === 'left');

  const renderChat = (chat: ChatSummary) => {
    const status = chatStatus(chat);
    return (
      <Row
        key={chat.id}
        icon={<span className="avatar">{chat.title.slice(0, 1).toUpperCase()}</span>}
        title={chat.title}
        hint={chat.type === 'supergroup' ? 'Супергруппа' : 'Группа'}
        value={<span className={`badge ${status.tone}`}>{status.label}</span>}
        onClick={() => props.onOpenChat(chat.id)}
        chevron
      />
    );
  };

  return (
    <div className="page">
      <h1 className="page-title">Warden</h1>
      <p className="page-subtitle">Привет, {me.user.first_name}! Выбери чат для настройки.</p>

      {me.isSuperAdmin && (
        <Section>
          <Row
            icon={<span className="avatar">🛡️</span>}
            title="Глобальное управление"
            hint="Обзор всех чатов, общие персоны, журнал"
            onClick={props.onOpenGlobal}
            chevron
          />
        </Section>
      )}

      <Section
        title="Мои чаты"
        footer="Здесь видны чаты, где ты администратор и где есть бот. Добавь бота в группу, чтобы она появилась в списке."
      >
        {active.length ? active.map(renderChat) : <Empty icon="🫥">Пока нет чатов</Empty>}
      </Section>

      {left.length > 0 && <Section title="Бот больше не в чате">{left.map(renderChat)}</Section>}
    </div>
  );
}
