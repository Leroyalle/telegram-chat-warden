import type { Session } from '../App';
import { api, type Persona, type PersonaDraft } from '../api';
import { PersonaManager } from '../components/PersonaEditor';
import { ErrorState, Loading, Section } from '../components/ui';
import { useAction, useAsync } from '../hooks';
import { AuditList } from '../tabs/AuditTab';
import { DayBars, formatTokens, formatUsd, KindBreakdown } from '../tabs/StatsTab';
import { confirm } from '../telegram';

export function GlobalScreen(_props: { session: Session }) {
  const overview = useAsync(() => api.overview(), []);
  const personas = useAsync(() => api.globalPersonas(), []);
  const { busy, run } = useAction();

  if (overview.loading && !overview.data) return <Loading />;
  if (overview.error || !overview.data) return <ErrorState message={overview.error ?? 'Нет данных'} onRetry={overview.reload} />;
  const o = overview.data;
  const custom = (personas.data ?? []).filter(persona => !persona.builtin);

  const create = async (draft: PersonaDraft) => {
    const created = await run(() => api.createGlobalPersona(draft), 'Персона создана');
    if (created) personas.reload();
    return !!created;
  };
  const update = async (id: string, draft: PersonaDraft) => {
    const updated = await run(() => api.updateGlobalPersona(id, draft), 'Сохранено');
    if (updated) personas.reload();
    return !!updated;
  };
  const remove = async (persona: Persona) => {
    if (!(await confirm(`Удалить общую персону «${persona.name}»? Чаты с ней вернутся к персоне по умолчанию.`))) return;
    const ok = await run(() => api.deleteGlobalPersona(persona.id).then(() => true), 'Удалено');
    if (ok) personas.reload();
  };

  return (
    <div className="page">
      <h1 className="page-title">Глобальное управление</h1>

      <div className="kpis">
        <div className="kpi">
          <strong>{o.chats.active}</strong>
          <span>активных чатов</span>
        </div>
        <div className="kpi">
          <strong>{o.chats.total}</strong>
          <span>всего в базе</span>
        </div>
        <div className="kpi">
          <strong>{o.week.total}</strong>
          <span>событий за неделю</span>
        </div>
        <div className="kpi">
          <strong>{o.week.failed}</strong>
          <span>ошибок за неделю</span>
        </div>
        <div className="kpi">
          <strong>{formatUsd(o.month.costUsd)}</strong>
          <span>расходы за 30 дней</span>
        </div>
        <div className="kpi">
          <strong>{formatTokens(o.month.promptTokens + o.month.completionTokens)}</strong>
          <span>токенов за 30 дней</span>
        </div>
      </div>

      <Section title="Сообщения бота по дням (UTC)">
        <DayBars stats={o.week} />
      </Section>
      <Section title="По типам за неделю">
        <KindBreakdown stats={o.week} />
      </Section>

      <h2 className="section-header">Общие персоны</h2>
      {personas.loading && !personas.data ? (
        <Loading />
      ) : (
        <PersonaManager
          personas={custom}
          busy={busy}
          emptyText="Общих персон нет. Они будут доступны во всех чатах."
          onCreate={create}
          onUpdate={update}
          onDelete={remove}
        />
      )}

      <Section title="Последние действия во всех чатах">
        <AuditList entries={o.audit} />
      </Section>
    </div>
  );
}
