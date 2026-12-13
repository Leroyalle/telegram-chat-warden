import { api } from '../api';
import { ChipsInput, NumberRow, Row, Section, Segmented, ToggleRow } from '../components/ui';
import { useAsync } from '../hooks';
import type { SettingsTabProps } from '../screens/ChatScreen';

export function ModerationTab({ settings, update, ctx }: SettingsTabProps) {
  const m = settings.moderation;
  const diagnostics = useAsync(() => api.diagnostics(ctx.chatId), [ctx.chatId]);
  const rights = diagnostics.data?.permissions;
  const missingRights =
    rights && m.enabled
      ? [
          !rights.canDeleteMessages && (m.links.enabled || m.flood.action === 'delete') && 'удалять сообщения',
          !rights.canRestrictMembers && m.flood.enabled && m.flood.action === 'mute' && 'блокировать пользователей',
        ].filter(Boolean)
      : [];

  return (
    <>
      {missingRights.length > 0 && (
        <Section>
          <Row
            icon={<span className="avatar">⚠️</span>}
            title="Боту не хватает прав"
            hint={`Сделайте бота администратором с правом: ${missingRights.join(', ')}. Без этого он сможет только ругаться.`}
          />
        </Section>
      )}

      <Section title="Модерация" footer="Мягкая модерация в дополнение к троллингу. Администраторы чата не модерируются.">
        <ToggleRow title="Включить модерацию" checked={m.enabled} onChange={v => update(d => void (d.moderation.enabled = v))} />
        <ToggleRow
          title="Комментировать действия"
          hint="Бот язвительно объясняет, за что наказал"
          checked={m.comment}
          onChange={v => update(d => void (d.moderation.comment = v))}
        />
      </Section>

      {m.enabled && (
        <>
          <Section title="Антифлуд" footer="Срабатывает, если участник пишет слишком много сообщений подряд.">
            <ToggleRow title="Включить" checked={m.flood.enabled} onChange={v => update(d => void (d.moderation.flood.enabled = v))} />
            {m.flood.enabled && (
              <>
                <NumberRow title="Больше сообщений, чем" value={m.flood.maxMessages} min={3} max={50} onChange={v => update(d => void (d.moderation.flood.maxMessages = v))} />
                <NumberRow title="За период" value={m.flood.windowSec} min={3} max={120} suffix="сек" onChange={v => update(d => void (d.moderation.flood.windowSec = v))} />
                <Row title="Что делать" stacked>
                  <Segmented
                    value={m.flood.action}
                    options={[
                      { value: 'warn', label: 'Предупредить' },
                      { value: 'delete', label: 'Удалить' },
                      { value: 'mute', label: 'Замьютить' },
                    ]}
                    onChange={v => update(d => void (d.moderation.flood.action = v))}
                  />
                </Row>
                {m.flood.action === 'mute' && (
                  <NumberRow title="Мьют на" value={m.flood.muteMinutes} min={1} max={1440} suffix="мин" onChange={v => update(d => void (d.moderation.flood.muteMinutes = v))} />
                )}
              </>
            )}
          </Section>

          <Section title="Ссылки" footer="Ссылки на разрешённые домены и их поддомены пропускаются.">
            <ToggleRow title="Фильтровать ссылки" checked={m.links.enabled} onChange={v => update(d => void (d.moderation.links.enabled = v))} />
            {m.links.enabled && (
              <>
                <Row title="Что делать" stacked>
                  <Segmented
                    value={m.links.action}
                    options={[
                      { value: 'warn', label: 'Предупредить' },
                      { value: 'delete', label: 'Удалить' },
                    ]}
                    onChange={v => update(d => void (d.moderation.links.action = v))}
                  />
                </Row>
                <Row title="Разрешённые домены" hint={`${m.links.allowedDomains.length}/100`} stacked>
                  <ChipsInput
                    values={m.links.allowedDomains}
                    max={100}
                    maxLength={100}
                    placeholder="youtube.com, t.me…"
                    onChange={v => update(d => void (d.moderation.links.allowedDomains = v))}
                  />
                </Row>
              </>
            )}
          </Section>
        </>
      )}
    </>
  );
}
