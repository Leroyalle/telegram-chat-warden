import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAction, useAsync } from '../hooks';
import { Spinner } from './ui';

/** Inline editor for what the bot remembers about one member: one note per line. */
export function NotesEditor(props: { chatId: number; userId: number; max: number; onSaved: (count: number) => void }) {
  const notes = useAsync(() => api.notes(props.chatId, props.userId), [props.chatId, props.userId]);
  const [draft, setDraft] = useState('');
  const { busy, run } = useAction();

  useEffect(() => {
    if (notes.data) setDraft(notes.data.map(note => note.text).join('\n'));
  }, [notes.data]);

  if (notes.loading && !notes.data) return <Spinner />;

  const save = async (lines: string[]) => {
    const saved = await run(() => api.saveNotes(props.chatId, props.userId, lines), 'Память обновлена');
    if (saved) {
      notes.setData(saved);
      props.onSaved(saved.length);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <textarea
        className="textarea"
        value={draft}
        placeholder={'Каждая заметка с новой строки, например:\nвечно опаздывает\nфанат Шелли'}
        onChange={e => setDraft(e.target.value)}
      />
      <span className="row-hint">До {props.max} заметок, лишние отбросятся.</span>
      <div className="btn-row">
        <button className="btn small danger" disabled={busy || !notes.data?.length} onClick={() => save([])}>
          Стереть память
        </button>
        <button className="btn small" disabled={busy} onClick={() => save(draft.split('\n'))}>
          Сохранить заметки
        </button>
      </div>
    </div>
  );
}
