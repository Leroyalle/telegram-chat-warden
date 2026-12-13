import { useMemo } from 'react';
import { CooldownRow } from '../components/CooldownRow';
import { NumberRow, Row, Section, SliderRow, ToggleRow } from '../components/ui';
import type { SettingsTabProps } from '../screens/ChatScreen';

function useTimeZones(current: string): string[] {
  return useMemo(() => {
    const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    return [...new Set([current, 'UTC', ...zones])].sort();
  }, [current]);
}

export function LimitsTab({ settings, update, ctx }: SettingsTabProps) {
  const { limits, context, model, access } = settings;
  const zones = useTimeZones(limits.timezone);

  return (
    <>
      <Section title="Частота" footer="Защищает чат от спама и экономит запросы к нейросети.">
        <CooldownRow title="Минимум между сообщениями бота" value={limits.globalCooldownSec} max={600} onChange={v => update(d => void (d.limits.globalCooldownSec = v))} />
        <CooldownRow title="Ответы одному участнику не чаще" value={limits.userCooldownSec} max={3600} onChange={v => update(d => void (d.limits.userCooldownSec = v))} />
        <NumberRow title="Лимит сообщений в сутки" hint="0 — без лимита" value={limits.dailyLimit} min={0} max={10_000} onChange={v => update(d => void (d.limits.dailyLimit = v))} />
      </Section>

      <Section
        title="Бюджет"
        footer="Расходы на нейросеть считаются по ценам OpenRouter, включая тесты в панели и обновление памяти. Бесплатные модели стоят $0."
      >
        <NumberRow
          title="Месячный бюджет"
          hint="0 — без ограничения"
          prefix="$"
          decimals={2}
          value={limits.monthlyBudgetUsd}
          min={0}
          max={10_000}
          onChange={v => update(d => void (d.limits.monthlyBudgetUsd = v))}
        />
      </Section>

      <Section title="Тихие часы" footer="В тихие часы бот не делает вбросов, не реагирует и не встречает новичков.">
        <ToggleRow title="Включить тихие часы" checked={limits.quietHours.enabled} onChange={v => update(d => void (d.limits.quietHours.enabled = v))} />
        {limits.quietHours.enabled && (
          <>
            <Row title="С">
              <input type="time" className="input compact" value={limits.quietHours.from} onChange={e => e.target.value && update(d => void (d.limits.quietHours.from = e.target.value))} />
            </Row>
            <Row title="До">
              <input type="time" className="input compact" value={limits.quietHours.to} onChange={e => e.target.value && update(d => void (d.limits.quietHours.to = e.target.value))} />
            </Row>
            <ToggleRow
              title="Отвечать на прямые обращения"
              hint="Упоминания, реплаи и команды работают и ночью"
              checked={limits.quietHours.allowDirect}
              onChange={v => update(d => void (d.limits.quietHours.allowDirect = v))}
            />
          </>
        )}
        <Row title="Часовой пояс" stacked>
          <select className="select" value={limits.timezone} onChange={e => update(d => void (d.limits.timezone = e.target.value))}>
            {zones.map(zone => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </Row>
      </Section>

      <Section title="Контекст" footer="Сколько последних сообщений чата бот видит, когда отвечает. Больше — умнее, но дороже.">
        <SliderRow title="Сообщений в контексте" value={context.historySize} min={0} max={30} onChange={v => update(d => void (d.context.historySize = v))} />
      </Section>

      <Section title="Нейросеть" footer={ctx.isSuperAdmin ? undefined : 'Модель может менять только глобальный администратор.'}>
        <SliderRow
          title="Креативность (temperature)"
          hint="Ниже — предсказуемее, выше — безумнее"
          value={model.temperature}
          min={0}
          max={2}
          step={0.1}
          format={v => v.toFixed(1)}
          onChange={v => update(d => void (d.model.temperature = v))}
        />
        <Row title="Модель" hint={`По умолчанию: ${ctx.session.catalog.defaultModel}`} stacked>
          <input
            className="input mono"
            value={model.override}
            maxLength={120}
            disabled={!ctx.isSuperAdmin}
            placeholder="Пусто — модель по умолчанию"
            onChange={e => update(d => void (d.model.override = e.target.value))}
          />
        </Row>
      </Section>

      {ctx.isSuperAdmin && (
        <Section title="Доступ" footer="Если выключить, этот чат смогут настраивать только глобальные администраторы.">
          <ToggleRow title="Админы чата могут управлять ботом" checked={access.allowChatAdmins} onChange={v => update(d => void (d.access.allowChatAdmins = v))} />
        </Section>
      )}
    </>
  );
}
