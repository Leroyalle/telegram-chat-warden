import { useCallback, useEffect, useState } from 'react';
import { api, type Catalog, type Me } from './api';
import { ErrorState, Loading } from './components/ui';
import { useAsync } from './hooks';
import { ChatListScreen } from './screens/ChatListScreen';
import { ChatScreen } from './screens/ChatScreen';
import { GlobalScreen } from './screens/GlobalScreen';
import { getInitData, getStartChatId, webApp } from './telegram';

type Route = { name: 'chats' } | { name: 'chat'; chatId: number } | { name: 'global' };

export interface Session {
  me: Me;
  catalog: Catalog;
}

export function App() {
  const startChatId = getStartChatId();
  const [stack, setStack] = useState<Route[]>(() =>
    startChatId === null ? [{ name: 'chats' }] : [{ name: 'chats' }, { name: 'chat', chatId: startChatId }],
  );
  const route = stack[stack.length - 1];
  const session = useAsync(async (): Promise<Session> => {
    const [me, catalog] = await Promise.all([api.me(), api.catalog()]);
    return { me, catalog };
  }, []);

  const push = useCallback((next: Route) => setStack(current => [...current, next]), []);
  const back = useCallback(() => setStack(current => (current.length > 1 ? current.slice(0, -1) : current)), []);

  useEffect(() => {
    const button = webApp?.BackButton;
    if (!button) return;
    if (stack.length > 1) button.show();
    else button.hide();
    button.onClick(back);
    return () => button.offClick(back);
  }, [stack.length, back]);

  useEffect(() => window.scrollTo(0, 0), [route]);

  if (!getInitData()) {
    return (
      <div className="center">
        <div style={{ fontSize: 48 }}>🔒</div>
        <div>Админ-панель открывается только из Telegram.</div>
      </div>
    );
  }
  if (session.loading && !session.data) return <Loading />;
  if (session.error || !session.data) return <ErrorState message={session.error ?? 'Нет данных'} onRetry={session.reload} />;

  switch (route.name) {
    case 'chats':
      return (
        <ChatListScreen
          session={session.data}
          onOpenChat={chatId => push({ name: 'chat', chatId })}
          onOpenGlobal={() => push({ name: 'global' })}
        />
      );
    case 'chat':
      return <ChatScreen key={route.chatId} chatId={route.chatId} session={session.data} onClose={back} />;
    case 'global':
      return <GlobalScreen session={session.data} />;
  }
}
