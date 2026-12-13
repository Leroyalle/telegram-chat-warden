import { api, type ScheduledJob } from '../api';
import { Row, Section, Segmented, ToggleRow } from '../components/ui';
import { useAction } from '../hooks';
import type { SettingsTabProps } from '../screens/ChatScreen';
import { confirm } from '../telegram';

const WEEKDAYS = [
  { value: 1, label: 'Пн' },
  { value: 2, label: 'Вт' },
  { value: 3, label: 'Ср' },
  { value: 4, label: 'Чт' },
  { value: 5, label: 'Пт' },
  { value: 6, label: 'Сб' },
  { value: 0, label: 'Вс' },
];

export function ScheduleTab({ settings, update, ctx, dirty }: SettingsTabProps & { dirty: boolean }) {
  const { schedule } = settings;
  const { busy, run } = useAction();
  const inactive = ctx.details.chat.status !== 'active';

  const runNow = async (job: ScheduledJob) => {
    if (dirty) {
      await confirm('Сначала сохраните изменения — бот использует сохранённые настройки.');
      return;
    }
    if (!(await confirm('Запустить прямо сейчас? Сообщение уйдёт в чат.'))) return;
    await run(() => api.runJob(ctx.chatId, job), 'Отправлено в чат');
  };

  const timeInput = (value: string, onChange: (value: string) => void) => (
    <input type="time" className="input compact" value={value} onChange={e => e.target.value && onChange(e.target.value)} />
  );
  const runButton = (job: ScheduledJob) => (
    <button className="btn small secondary" disabled={busy || inactive} onClick={() => runNow(job)}>
      ▶ Запустить сейчас
    </button>
  );

  return (
    <>
      <p className="section-footer" style={{ margin: '0 16px 16px' }}>
        Время — в часовом поясе чата ({settings.limits.timezone}), его можно поменять на вкладке «Лимиты». Расписание
        работает и в тихие часы: вы же сами выбрали время.
      </p>

      <Section title="☀️ Утренняя прожарка" footer="Каждый день бот выбирает жертву среди тех, кто писал последние 3 дня (мишени — чаще, защищённые — никогда).">
        <ToggleRow title="Включить" checked={schedule.morningRoast.enabled} onChange={v => update(d => void (d.schedule.morningRoast.enabled = v))} />
        <Row title="Время">{timeInput(schedule.morningRoast.time, v => update(d => void (d.schedule.morningRoast.time = v)))}</Row>
        <Row title="" stacked>
          {runButton('morning_roast')}
        </Row>
      </Section>

      <Section title="🌙 Итоги дня" footer="Топ болтунов за день с комментариями бота.">
        <ToggleRow title="Включить" checked={schedule.dailySummary.enabled} onChange={v => update(d => void (d.schedule.dailySummary.enabled = v))} />
        <Row title="Время">{timeInput(schedule.dailySummary.time, v => update(d => void (d.schedule.dailySummary.time = v)))}</Row>
        <Row title="" stacked>
          {runButton('daily_summary')}
        </Row>
      </Section>

      <Section title="🏆 Номинация недели" footer="Раз в неделю самый активный участник получает «награду».">
        <ToggleRow
          title="Включить"
          checked={schedule.weeklyNomination.enabled}
          onChange={v => update(d => void (d.schedule.weeklyNomination.enabled = v))}
        />
        <Row title="Название номинации" stacked>
          <input
            className="input"
            maxLength={60}
            value={schedule.weeklyNomination.title}
            onChange={e => update(d => void (d.schedule.weeklyNomination.title = e.target.value))}
          />
        </Row>
        <Row title="День недели" stacked>
          <Segmented value={schedule.weeklyNomination.weekday} options={WEEKDAYS} onChange={v => update(d => void (d.schedule.weeklyNomination.weekday = v))} />
        </Row>
        <Row title="Время">{timeInput(schedule.weeklyNomination.time, v => update(d => void (d.schedule.weeklyNomination.time = v)))}</Row>
        <Row title="" stacked>
          {runButton('weekly_nomination')}
        </Row>
      </Section>
    </>
  );
}
