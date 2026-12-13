import { useState } from 'react';
import type { Persona, PersonaDraft } from '../api';
import { Row, Section } from './ui';

const EMPTY: PersonaDraft = { name: '', emoji: '🎭', description: '', prompt: '' };

export function PersonaEditor(props: {
  initial?: Persona;
  busy: boolean;
  onSave: (draft: PersonaDraft) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<PersonaDraft>(
    props.initial
      ? { name: props.initial.name, emoji: props.initial.emoji, description: props.initial.description, prompt: props.initial.prompt }
      : EMPTY,
  );
  const set = (patch: Partial<PersonaDraft>) => setDraft(current => ({ ...current, ...patch }));
  const valid = draft.name.trim().length > 0 && draft.prompt.trim().length >= 10;

  return (
    <Section
      title={props.initial ? 'Редактирование персоны' : 'Новая персона'}
      footer="Опишите характер от второго лица: «Ты …». Правила безопасности и настройки тона добавятся автоматически."
    >
      <Row title="Эмодзи и название" stacked>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" style={{ width: 64, textAlign: 'center' }} maxLength={8} value={draft.emoji} onChange={e => set({ emoji: e.target.value })} />
          <input className="input" maxLength={60} placeholder="Например: Токсичный геймер" value={draft.name} onChange={e => set({ name: e.target.value })} />
        </div>
      </Row>
      <Row title="Короткое описание" stacked>
        <input className="input" maxLength={200} value={draft.description} onChange={e => set({ description: e.target.value })} />
      </Row>
      <Row title="Характер (промпт)" hint={`${draft.prompt.length}/3000`} stacked>
        <textarea
          className="textarea"
          style={{ minHeight: 160 }}
          maxLength={3000}
          placeholder="Ты бывший олимпиадник по математике, который презирает гуманитариев…"
          value={draft.prompt}
          onChange={e => set({ prompt: e.target.value })}
        />
      </Row>
      <Row title="" stacked>
        <div className="btn-row">
          <button className="btn secondary" onClick={props.onCancel} disabled={props.busy}>
            Отмена
          </button>
          <button className="btn" onClick={() => props.onSave(draft)} disabled={props.busy || !valid}>
            Сохранить
          </button>
        </div>
      </Row>
    </Section>
  );
}

/** List of custom personas with create / edit / delete, shared by chat and global scopes. */
export function PersonaManager(props: {
  personas: Persona[];
  busy: boolean;
  emptyText: string;
  onCreate: (draft: PersonaDraft) => Promise<boolean>;
  onUpdate: (id: string, draft: PersonaDraft) => Promise<boolean>;
  onDelete: (persona: Persona) => void;
}) {
  const [editing, setEditing] = useState<Persona | 'new' | null>(null);

  if (editing) {
    return (
      <PersonaEditor
        initial={editing === 'new' ? undefined : editing}
        busy={props.busy}
        onCancel={() => setEditing(null)}
        onSave={async draft => {
          const ok = editing === 'new' ? await props.onCreate(draft) : await props.onUpdate(editing.id, draft);
          if (ok) setEditing(null);
        }}
      />
    );
  }

  return (
    <>
      <Section>
        {props.personas.length === 0 && (
          <Row title={<span className="muted">{props.emptyText}</span>} />
        )}
        {props.personas.map(persona => (
          <Row
            key={persona.id}
            icon={<span className="avatar">{persona.emoji}</span>}
            title={persona.name}
            hint={persona.description || persona.prompt.slice(0, 80)}
            stacked
          >
            <div className="btn-row">
              <button className="btn small secondary" onClick={() => setEditing(persona)} disabled={props.busy}>
                Изменить
              </button>
              <button className="btn small danger" onClick={() => props.onDelete(persona)} disabled={props.busy}>
                Удалить
              </button>
            </div>
          </Row>
        ))}
      </Section>
      <button className="btn secondary block" style={{ marginBottom: 20 }} onClick={() => setEditing('new')}>
        + Создать персону
      </button>
    </>
  );
}
