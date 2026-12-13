import { api } from '../api';
import { Empty, Row, Section, SliderRow, Toggle } from '../components/ui';
import { useAction } from '../hooks';
import type { SettingsTabProps } from '../screens/ChatScreen';
import { confirm } from '../telegram';

const MAX_TOPICS = 50;

const newId = () =>
  typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

export function TopicsTab({ settings, update, ctx, dirty }: SettingsTabProps & { dirty: boolean }) {
  const { topics } = settings;
  const { busy, run } = useAction();

  const add = () =>
    update(d => void d.topics.push({ id: newId(), title: 'Новая тема', prompt: '', weight: 1, enabled: true }));

  const startNow = async (topicId: string | null) => {
    if (dirty) {
      await confirm('Сначала сохраните изменения — бот использует сохранённые настройки.');
      return;
    }
    await run(() => api.discussion(ctx.chatId, topicId), 'Спор запущен');
  };

  return (
    <>
      <Section
        title={`Темы для споров · ${topics.length}/${MAX_TOPICS}`}
        footer="Используются для споров и оживления тишины. Вес — насколько часто тема выпадает относительно других."
      >
        {topics.length === 0 && <Empty icon="💭">Тем пока нет — бот будет спорить о чём угодно</Empty>}
        {topics.map((topic, index) => (
          <Row
            key={topic.id}
            title={
              <input
                className="input"
                value={topic.title}
                maxLength={80}
                placeholder="Название темы"
                onChange={e => update(d => void (d.topics[index].title = e.target.value))}
              />
            }
            stacked
          >
            <textarea
              className="textarea"
              value={topic.prompt}
              maxLength={1000}
              placeholder="Что именно обсуждать и какую позицию занимать (необязательно)"
              onChange={e => update(d => void (d.topics[index].prompt = e.target.value))}
            />
            <SliderRow title="Вес" value={topic.weight} min={1} max={10} onChange={v => update(d => void (d.topics[index].weight = v))} />
            <div className="btn-row" style={{ alignItems: 'center' }}>
              <Toggle checked={topic.enabled} label="Тема включена" onChange={v => update(d => void (d.topics[index].enabled = v))} />
              <span className="muted" style={{ flex: 1 }}>
                {topic.enabled ? 'Включена' : 'Выключена'}
              </span>
              <button className="btn small secondary" disabled={busy || !topic.title.trim()} onClick={() => startNow(topic.id)}>
                ▶ Сейчас
              </button>
              <button className="btn small danger" onClick={() => update(d => void d.topics.splice(index, 1))}>
                Удалить
              </button>
            </div>
          </Row>
        ))}
      </Section>

      <div className="btn-row" style={{ marginBottom: 20 }}>
        <button className="btn secondary" onClick={add} disabled={topics.length >= MAX_TOPICS}>
          + Добавить тему
        </button>
        <button className="btn secondary" onClick={() => startNow(null)} disabled={busy}>
          🎲 Спор на случайную тему
        </button>
      </div>
    </>
  );
}
