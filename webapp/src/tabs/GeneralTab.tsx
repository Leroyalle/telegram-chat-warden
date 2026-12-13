import { api } from '../api';
import { SettingsTransfer } from '../components/SettingsTransfer';
import { Row, Section, ToggleRow } from '../components/ui';
import { formatDateTime, useAction } from '../hooks';
import type { SettingsTabProps } from '../screens/ChatScreen';
import { confirm } from '../telegram';

const PAUSE_PRESETS = [
  { minutes: 30, label: '30 мин' },
  { minutes: 60, label: '1 час' },
  { minutes: 180, label: '3 часа' },
  { minutes: 720, label: '12 часов' },
  { minutes: 1440, label: 'Сутки' },
];

export function GeneralTab({ settings, update, ctx, onForgotten }: SettingsTabProps & { onForgotten: () => void }) {
  const { chat, personas } = ctx.details;
  const { busy, run } = useAction();
  const inactive = chat.status !== 'active';

  const pause = async (minutes: number) => {
    const result = await run(() => api.pause(ctx.chatId, minutes), 'Бот на паузе');
    if (result) ctx.applyDetails(result);
  };
  const resume = async () => {
    const result = await run(() => api.resume(ctx.chatId), 'Пауза снята');
    if (result) ctx.applyDetails(result);
  };
  const reset = async () => {
    if (!(await confirm('Сбросить все настройки чата к значениям по умолчанию?'))) return;
    const result = await run(() => api.resetSettings(ctx.chatId), 'Настройки сброшены');
    if (result) ctx.applyDetails(result);
  };
  const forget = async () => {
    if (!(await confirm('Удалить чат и всю его статистику из базы? Это необратимо.'))) return;
    const result = await run(() => api.forget(ctx.chatId).then(() => true), 'Чат удалён');
    if (result) onForgotten();
  };

  return (
    <>
      {inactive && (
        <Section>
          <Row title="Бота удалили из этого чата" hint="Настройки сохранятся, если его вернут обратно." />
        </Section>
      )}

      <Section title="Состояние" footer="Главный выключатель. Выключенный бот не отвечает и не реагирует ни на что.">
        <ToggleRow title="Бот включён" checked={settings.enabled} onChange={value => update(d => void (d.enabled = value))} />
      </Section>

      <Section
        title="Пауза"
        footer="Пауза применяется сразу, без сохранения. В чате то же самое делают команды /pause и /resume."
      >
        {chat.pausedUntil ? (
          <Row title="На паузе" hint={`До ${formatDateTime(chat.pausedUntil)}`}>
            <button className="btn small secondary" onClick={resume} disabled={busy}>
              Снять
            </button>
          </Row>
        ) : (
          <Row title="Помолчать" stacked>
            <div className="btn-row">
              {PAUSE_PRESETS.map(preset => (
                <button
                  key={preset.minutes}
                  className="btn small secondary"
                  disabled={busy || inactive}
                  onClick={() => pause(preset.minutes)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </Row>
        )}
      </Section>

      <Section title="Персона" footer="Персона задаёт характер бота. Свою персону можно создать на вкладке «Персоны».">
        {personas.map(persona => (
          <Row
            key={persona.id}
            icon={<span className="avatar">{persona.emoji}</span>}
            title={persona.name}
            hint={persona.description || (persona.builtin ? undefined : 'Своя персона')}
            value={settings.personaId === persona.id ? <span style={{ color: 'var(--accent)', fontSize: 20 }}>✓</span> : ''}
            onClick={() => update(d => void (d.personaId = persona.id))}
          />
        ))}
      </Section>

      <Section
        title="Уведомления в личку"
        footer="Бот пишет админам, которые хотя бы раз запускали его в личке. Глобальные админы также узнают о добавлении и удалении бота из чатов."
      >
        <ToggleRow
          title="Лимиты и бюджет"
          hint="Когда кончился суточный лимит или месячный бюджет"
          checked={settings.notifications.limits}
          onChange={value => update(d => void (d.notifications.limits = value))}
        />
        <ToggleRow
          title="Сбои нейросети"
          hint="Когда модель несколько раз подряд не отвечает"
          checked={settings.notifications.errors}
          onChange={value => update(d => void (d.notifications.errors = value))}
        />
      </Section>

      <SettingsTransfer settings={settings} update={update} ctx={ctx} />

      <Section title="Опасная зона">
        <Row title="Сбросить настройки" hint="Вернуть всё как было при добавлении бота">
          <button className="btn small danger" onClick={reset} disabled={busy}>
            Сбросить
          </button>
        </Row>
        {ctx.isSuperAdmin && inactive && (
          <Row title="Удалить чат из базы" hint="Удалит настройки, участников и статистику">
            <button className="btn small danger" onClick={forget} disabled={busy}>
              Удалить
            </button>
          </Row>
        )}
      </Section>
    </>
  );
}
