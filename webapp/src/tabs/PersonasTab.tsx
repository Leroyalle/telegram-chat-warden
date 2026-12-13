import { api, type Persona, type PersonaDraft } from '../api';
import { PersonaManager } from '../components/PersonaEditor';
import { Section, Row } from '../components/ui';
import { useAction } from '../hooks';
import type { SettingsTabProps } from '../screens/ChatScreen';
import { confirm } from '../telegram';

export function PersonasTab({ ctx }: SettingsTabProps) {
  const { busy, run } = useAction();
  const own = ctx.details.personas.filter(persona => persona.chatId === ctx.chatId);
  const shared = ctx.details.personas.filter(persona => !persona.builtin && persona.chatId === null);

  const create = async (draft: PersonaDraft) => {
    const created = await run(() => api.createPersona(ctx.chatId, draft), 'Персона создана');
    if (created) ctx.reload();
    return !!created;
  };
  const updatePersona = async (id: string, draft: PersonaDraft) => {
    const updated = await run(() => api.updatePersona(ctx.chatId, id, draft), 'Сохранено');
    if (updated) ctx.reload();
    return !!updated;
  };
  const remove = async (persona: Persona) => {
    if (!(await confirm(`Удалить персону «${persona.name}»? Если она выбрана, бот вернётся к персоне по умолчанию.`))) return;
    const ok = await run(() => api.deletePersona(ctx.chatId, persona.id).then(() => true), 'Удалено');
    if (ok) ctx.reload();
  };

  return (
    <>
      <h2 className="section-header">Персоны этого чата</h2>
      <PersonaManager
        personas={own}
        busy={busy}
        emptyText="Своих персон пока нет"
        onCreate={create}
        onUpdate={updatePersona}
        onDelete={remove}
      />
      {shared.length > 0 && (
        <Section title="Общие персоны" footer="Созданы глобальными администраторами и доступны во всех чатах.">
          {shared.map(persona => (
            <Row key={persona.id} icon={<span className="avatar">{persona.emoji}</span>} title={persona.name} hint={persona.description} />
          ))}
        </Section>
      )}
      <p className="section-footer">Выбрать активную персону можно на вкладке «Основное».</p>
    </>
  );
}
