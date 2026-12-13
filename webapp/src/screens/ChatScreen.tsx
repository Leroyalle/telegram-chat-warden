import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '../App';
import { api, type ChatDetails, type ChatSettings } from '../api';
import { ErrorState, Loading } from '../components/ui';
import { useAction, useAsync } from '../hooks';
import { AuditTab } from '../tabs/AuditTab';
import { DiagnosticsTab } from '../tabs/DiagnosticsTab';
import { ModerationTab } from '../tabs/ModerationTab';
import { ScheduleTab } from '../tabs/ScheduleTab';
import { GeneralTab } from '../tabs/GeneralTab';
import { LimitsTab } from '../tabs/LimitsTab';
import { PeopleTab } from '../tabs/PeopleTab';
import { PersonasTab } from '../tabs/PersonasTab';
import { PlaygroundTab } from '../tabs/PlaygroundTab';
import { StatsTab } from '../tabs/StatsTab';
import { ToneTab } from '../tabs/ToneTab';
import { TopicsTab } from '../tabs/TopicsTab';
import { TriggersTab } from '../tabs/TriggersTab';
import { confirm, webApp } from '../telegram';
import { chatStatus } from './ChatListScreen';

export interface ChatContext {
  chatId: number;
  details: ChatDetails;
  session: Session;
  isSuperAdmin: boolean;
  /** Replaces server state, e.g. after pause/resume or persona changes. */
  applyDetails: (details: ChatDetails) => void;
  reload: () => void;
}

export interface SettingsTabProps {
  settings: ChatSettings;
  update: (mutate: (draft: ChatSettings) => void) => void;
  ctx: ChatContext;
}

const TABS = [
  { id: 'general', label: '⚙️ Основное' },
  { id: 'tone', label: '🎭 Тон' },
  { id: 'triggers', label: '⚡ Триггеры' },
  { id: 'limits', label: '⏱ Лимиты' },
  { id: 'people', label: '👥 Люди' },
  { id: 'schedule', label: '🗓 Расписание' },
  { id: 'moderation', label: '🛡 Модерация' },
  { id: 'topics', label: '💬 Темы' },
  { id: 'personas', label: '🧬 Персоны' },
  { id: 'playground', label: '🧪 Тест' },
  { id: 'stats', label: '📊 Статистика' },
  { id: 'diagnostics', label: '🩺 Диагностика' },
  { id: 'audit', label: '📜 Журнал' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export function ChatScreen(props: { chatId: number; session: Session; onClose: () => void }) {
  const loaded = useAsync(() => api.chat(props.chatId), [props.chatId]);
  const [tab, setTab] = useState<TabId>('general');
  const [draft, setDraft] = useState<ChatSettings | null>(null);
  const { busy, run } = useAction();

  const saved = loaded.data?.chat.settings;
  const savedJson = saved ? JSON.stringify(saved) : '';
  // Reset the draft only when the stored settings actually change, so pausing or editing
  // personas doesn't throw away unsaved edits.
  useEffect(() => {
    if (savedJson) setDraft(JSON.parse(savedJson));
  }, [savedJson]);

  const dirty = useMemo(() => !!draft && JSON.stringify(draft) !== savedJson, [draft, savedJson]);

  useEffect(() => {
    if (!webApp) return;
    if (dirty) webApp.enableClosingConfirmation();
    else webApp.disableClosingConfirmation();
  }, [dirty]);

  const update = useCallback((mutate: (draft: ChatSettings) => void) => {
    setDraft(current => {
      if (!current) return current;
      const next = structuredClone(current);
      mutate(next);
      return next;
    });
  }, []);

  const applyDetails = loaded.setData;

  const save = async () => {
    if (!draft) return;
    const result = await run(() => api.saveSettings(props.chatId, draft), 'Сохранено');
    if (result) applyDetails(result);
  };

  const discard = async () => {
    if (saved && (await confirm('Отменить несохранённые изменения?'))) setDraft(structuredClone(saved));
  };

  if (loaded.loading && !loaded.data) return <Loading />;
  if (loaded.error || !loaded.data || !draft) {
    return <ErrorState message={loaded.error ?? 'Нет данных'} onRetry={loaded.reload} />;
  }

  const ctx: ChatContext = {
    chatId: props.chatId,
    details: loaded.data,
    session: props.session,
    isSuperAdmin: props.session.me.isSuperAdmin,
    applyDetails,
    reload: loaded.reload,
  };
  const tabProps: SettingsTabProps = { settings: draft, update, ctx };
  const status = chatStatus(loaded.data.chat);

  return (
    <div className="page">
      <h1 className="page-title">{loaded.data.chat.title}</h1>
      <p className="page-subtitle">
        <span className={`badge ${status.tone}`}>{status.label}</span>
      </p>

      <nav className="tabs" role="tablist">
        {TABS.map(item => (
          <button key={item.id} role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
      </nav>

      {tab === 'general' && <GeneralTab {...tabProps} onForgotten={props.onClose} />}
      {tab === 'tone' && <ToneTab {...tabProps} />}
      {tab === 'triggers' && <TriggersTab {...tabProps} />}
      {tab === 'limits' && <LimitsTab {...tabProps} />}
      {tab === 'people' && <PeopleTab {...tabProps} />}
      {tab === 'schedule' && <ScheduleTab {...tabProps} dirty={dirty} />}
      {tab === 'moderation' && <ModerationTab {...tabProps} />}
      {tab === 'topics' && <TopicsTab {...tabProps} dirty={dirty} />}
      {tab === 'personas' && <PersonasTab {...tabProps} />}
      {tab === 'playground' && <PlaygroundTab {...tabProps} />}
      {tab === 'stats' && <StatsTab ctx={ctx} />}
      {tab === 'diagnostics' && <DiagnosticsTab ctx={ctx} />}
      {tab === 'audit' && <AuditTab ctx={ctx} />}

      {dirty && (
        <div className="save-bar">
          <button className="btn secondary" onClick={discard} disabled={busy}>
            Отменить
          </button>
          <button className="btn" onClick={save} disabled={busy}>
            {busy ? 'Сохраняю…' : 'Сохранить'}
          </button>
        </div>
      )}
    </div>
  );
}
