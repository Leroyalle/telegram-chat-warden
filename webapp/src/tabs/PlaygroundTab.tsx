import { useState } from 'react';
import { api } from '../api';
import { Row, Section, Segmented } from '../components/ui';
import { useAction } from '../hooks';
import type { SettingsTabProps } from '../screens/ChatScreen';
import { confirm } from '../telegram';

const SCENARIOS: { value: string; label: string; needsText: boolean; needsName: boolean }[] = [
  { value: 'mention', label: 'Ответ', needsText: true, needsName: true },
  { value: 'random', label: 'Вброс', needsText: true, needsName: true },
  { value: 'roast', label: 'Прожарка', needsText: true, needsName: true },
  { value: 'verdict', label: 'Вердикт', needsText: true, needsName: true },
  { value: 'join', label: 'Новичок', needsText: false, needsName: true },
  { value: 'leave', label: 'Ушёл', needsText: false, needsName: true },
  { value: 'clown', label: 'Клоун', needsText: false, needsName: true },
  { value: 'discussion', label: 'Спор', needsText: false, needsName: false },
];

export function PlaygroundTab({ settings, ctx }: SettingsTabProps) {
  const [scenario, setScenario] = useState('mention');
  const [name, setName] = useState('Вася');
  const [text, setText] = useState('Ну и что ты мне сделаешь?');
  const [results, setResults] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const preview = useAction();
  const send = useAction();
  const current = SCENARIOS.find(item => item.value === scenario)!;
  const inactive = ctx.details.chat.status !== 'active';

  const generate = async () => {
    const result = await preview.run(() => api.preview(ctx.chatId, { scenario, text, name, settings }));
    if (result) setResults(previous => [result.text, ...previous].slice(0, 5));
  };

  const say = async () => {
    if (!(await confirm('Отправить это сообщение в чат от имени бота?'))) return;
    const ok = await send.run(() => api.say(ctx.chatId, message).then(() => true), 'Отправлено');
    if (ok) setMessage('');
  };

  return (
    <>
      <Section
        title="Проверка ответов"
        footer="Генерация с текущими, даже несохранёнными настройками. В чат ничего не отправляется и лимит не тратится."
      >
        <Row title="Сценарий" stacked>
          <div style={{ overflowX: 'auto' }}>
            <Segmented value={scenario} options={SCENARIOS} onChange={setScenario} />
          </div>
        </Row>
        {current.needsName && (
          <Row title="Имя участника" stacked>
            <input className="input" maxLength={64} value={name} onChange={e => setName(e.target.value)} />
          </Row>
        )}
        {current.needsText && (
          <Row title="Сообщение" stacked>
            <textarea className="textarea" maxLength={1000} value={text} onChange={e => setText(e.target.value)} />
          </Row>
        )}
        <Row title="" stacked>
          <button className="btn block" onClick={generate} disabled={preview.busy}>
            {preview.busy ? 'Думаю…' : '✨ Сгенерировать'}
          </button>
        </Row>
      </Section>

      {results.length > 0 && (
        <Section title="Результаты">
          {results.map((result, index) => (
            <Row key={`${index}-${result.slice(0, 10)}`} title={<div className="bubble">{result}</div>} />
          ))}
        </Section>
      )}

      <Section title="Написать от имени бота" footer="Сообщение уйдёт в чат как есть, без нейросети.">
        <Row title="" stacked>
          <textarea
            className="textarea"
            maxLength={4096}
            placeholder="Текст сообщения"
            value={message}
            onChange={e => setMessage(e.target.value)}
          />
          <button className="btn block" onClick={say} disabled={send.busy || inactive || !message.trim()}>
            Отправить в чат
          </button>
        </Row>
      </Section>
    </>
  );
}
