import { useEffect, useState } from 'react';
import { api, type Member } from '../api';
import { NotesEditor } from '../components/NotesEditor';
import { Empty, NumberRow, Row, Section, SliderRow, Spinner, ToggleRow } from '../components/ui';
import { formatDateTime, useAction, useAsync } from '../hooks';
import type { SettingsTabProps } from '../screens/ChatScreen';
import { confirm } from '../telegram';

type ListKey = 'targets' | 'immune';

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function PeopleTab({ settings, update, ctx }: SettingsTabProps) {
  const [query, setQuery] = useState('');
  const search = useDebounced(query, 300);
  const members = useAsync(() => api.members(ctx.chatId, search), [ctx.chatId, search]);
  const known = useAsync(() => api.members(ctx.chatId, ''), [ctx.chatId]);
  const { busy, run } = useAction();
  const { people, memory } = settings;
  const [openNotes, setOpenNotes] = useState<number | null>(null);
  const [noteCounts, setNoteCounts] = useState<Record<number, number>>({});

  const nameOf = (userId: number) => {
    const member = [...(known.data ?? []), ...(members.data ?? [])].find(item => item.userId === userId);
    return member ? member.displayName : `ID ${userId}`;
  };

  const toggle = (key: ListKey, userId: number) =>
    update(d => {
      const list = d.people[key];
      const index = list.indexOf(userId);
      if (index >= 0) list.splice(index, 1);
      else {
        list.push(userId);
        // A person can't be both a favourite target and protected.
        const other = d.people[key === 'targets' ? 'immune' : 'targets'];
        if (other.includes(userId)) other.splice(other.indexOf(userId), 1);
      }
    });

  const roast = async (member: Member) => {
    if (!(await confirm(`Прожарить ${member.displayName} прямо сейчас в чате?`))) return;
    await run(() => api.roast(ctx.chatId, member.userId), 'Прожарка отправлена 🔥');
  };

  const renderList = (key: ListKey, title: string, footer: string, empty: string) => (
    <Section title={title} footer={footer}>
      {people[key].length ? (
        people[key].map(userId => (
          <Row key={userId} title={nameOf(userId)}>
            <button className="link-button" onClick={() => toggle(key, userId)}>
              Убрать
            </button>
          </Row>
        ))
      ) : (
        <Empty icon="—">{empty}</Empty>
      )}
    </Section>
  );

  return (
    <>
      {renderList('targets', '🎯 Мишени', 'Бот чаще и жёстче подкалывает этих людей.', 'Никого')}
      {people.targets.length > 0 && (
        <Section>
          <SliderRow
            title="Множитель шанса для мишеней"
            value={people.targetChanceMultiplier}
            min={1}
            max={10}
            step={0.5}
            format={v => `×${v}`}
            onChange={v => update(d => void (d.people.targetChanceMultiplier = v))}
          />
        </Section>
      )}
      {renderList('immune', '🛡 Под защитой', 'Бот не трогает этих людей и отвечает им вежливо.', 'Никого')}

      <Section
        title="🧠 Память"
        footer="Бот ведёт короткие заметки об участниках («вечно опаздывает», «фанат Шелли») и использует их в подколах. Чувствительное (здоровье, адреса, взгляды и т. п.) не записывается. Участник может стереть память о себе командой /forgetme."
      >
        <ToggleRow title="Запоминать участников" checked={memory.enabled} onChange={v => update(d => void (d.memory.enabled = v))} />
        {memory.enabled && (
          <>
            <NumberRow title="Обновлять заметки каждые" value={memory.learnEvery} min={5} max={200} suffix="сообщ." onChange={v => update(d => void (d.memory.learnEvery = v))} />
            <NumberRow title="Заметок на человека" value={memory.maxNotesPerUser} min={1} max={20} onChange={v => update(d => void (d.memory.maxNotesPerUser = v))} />
          </>
        )}
      </Section>

      <Section title="Участники" footer="Бот запоминает тех, кто писал в чат при нём.">
        <Row title="Поиск" stacked>
          <input className="input" value={query} placeholder="Имя, @username или ID" onChange={e => setQuery(e.target.value)} />
        </Row>
        {members.loading && !members.data ? (
          <div className="row" style={{ justifyContent: 'center' }}>
            <Spinner />
          </div>
        ) : members.data?.length ? (
          members.data.map(member => (
            <Row
              key={member.userId}
              title={
                <>
                  {member.displayName} {member.username && <span className="muted">@{member.username}</span>}
                </>
              }
              hint={`${member.messageCount} сообщ. · ${member.leftAt ? 'вышел' : `был ${formatDateTime(member.lastSeenAt)}`}`}
              stacked
            >
              <div className="btn-row">
                <button className="btn small secondary" onClick={() => toggle('targets', member.userId)}>
                  {people.targets.includes(member.userId) ? '✓ Мишень' : '🎯 Мишень'}
                </button>
                <button className="btn small secondary" onClick={() => toggle('immune', member.userId)}>
                  {people.immune.includes(member.userId) ? '✓ Защита' : '🛡 Защита'}
                </button>
                <button
                  className="btn small danger"
                  disabled={busy || people.immune.includes(member.userId) || !!member.leftAt}
                  onClick={() => roast(member)}
                >
                  🔥 Прожарить
                </button>
                <button className="btn small secondary" onClick={() => setOpenNotes(openNotes === member.userId ? null : member.userId)}>
                  🧠 {noteCounts[member.userId] ?? member.noteCount ?? 0}
                </button>
              </div>
              {openNotes === member.userId && (
                <NotesEditor
                  chatId={ctx.chatId}
                  userId={member.userId}
                  max={memory.maxNotesPerUser}
                  onSaved={count => setNoteCounts(current => ({ ...current, [member.userId]: count }))}
                />
              )}
            </Row>
          ))
        ) : (
          <Empty icon="🔍">Никого не найдено</Empty>
        )}
      </Section>
    </>
  );
}
