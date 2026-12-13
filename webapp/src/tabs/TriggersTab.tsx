import { api } from '../api';
import { CooldownRow } from '../components/CooldownRow';
import { ChipsInput, NumberRow, Row, Section, SliderRow, ToggleRow } from '../components/ui';
import { formatPercent } from '../format';
import { useAction } from '../hooks';
import type { SettingsTabProps } from '../screens/ChatScreen';

export function TriggersTab({ settings, update, ctx }: SettingsTabProps) {
  const t = settings.triggers;
  const c = settings.commands;
  const reactions = ctx.session.catalog.reactions;
  const media = useAction();

  return (
    <>
      <Section
        title="Обращения к боту"
        footer="Бот отвечает, когда его упоминают по @username, по одному из имён ниже или отвечают на его сообщение."
      >
        <ToggleRow title="Отвечать на упоминания" checked={t.mention.enabled} onChange={v => update(d => void (d.triggers.mention.enabled = v))} />
        {t.mention.enabled && (
          <>
            <CooldownRow title="Пауза между ответами" value={t.mention.cooldownSec} max={3600} onChange={v => update(d => void (d.triggers.mention.cooldownSec = v))} />
            <Row title="Имена-триггеры" hint="Слова, на которые бот откликается как на упоминание" stacked>
              <ChipsInput
                values={t.mention.aliases}
                max={20}
                maxLength={32}
                placeholder="бот, варден…"
                onChange={v => update(d => void (d.triggers.mention.aliases = v))}
              />
            </Row>
          </>
        )}
        <ToggleRow title="Отвечать на реплаи" checked={t.reply.enabled} onChange={v => update(d => void (d.triggers.reply.enabled = v))} />
        {t.reply.enabled && (
          <CooldownRow title="Пауза между ответами на реплаи" value={t.reply.cooldownSec} max={3600} onChange={v => update(d => void (d.triggers.reply.cooldownSec = v))} />
        )}
      </Section>

      <Section title="Случайные вбросы" footer="Бот сам влезает в разговор и подкалывает автора случайного сообщения.">
        <ToggleRow title="Включить" checked={t.random.enabled} onChange={v => update(d => void (d.triggers.random.enabled = v))} />
        {t.random.enabled && (
          <>
            <SliderRow title="Шанс на сообщение" value={t.random.chance} min={0} max={100} step={0.5} format={formatPercent} onChange={v => update(d => void (d.triggers.random.chance = v))} />
            <CooldownRow title="Не чаще чем раз в" value={t.random.cooldownSec} max={86_400} onChange={v => update(d => void (d.triggers.random.cooldownSec = v))} />
          </>
        )}
      </Section>

      <Section title="Ключевые слова" footer="Если в сообщении встречается слово или фраза целиком, бот может высказаться на эту тему.">
        <ToggleRow title="Включить" checked={t.keywords.enabled} onChange={v => update(d => void (d.triggers.keywords.enabled = v))} />
        {t.keywords.enabled && (
          <>
            <Row title="Слова и фразы" hint={`${t.keywords.words.length}/100, можно через запятую`} stacked>
              <ChipsInput values={t.keywords.words} max={100} maxLength={48} placeholder="brawl stars, математика…" onChange={v => update(d => void (d.triggers.keywords.words = v))} />
            </Row>
            <SliderRow title="Шанс ответа" value={t.keywords.chance} min={0} max={100} format={formatPercent} onChange={v => update(d => void (d.triggers.keywords.chance = v))} />
            <CooldownRow title="Не чаще чем раз в" value={t.keywords.cooldownSec} max={86_400} onChange={v => update(d => void (d.triggers.keywords.cooldownSec = v))} />
          </>
        )}
      </Section>

      <Section title="Споры" footer="Бот сам начинает спор на одну из тем с вкладки «Темы». Без тем спорит о чём угодно.">
        <ToggleRow title="Начинать споры" checked={t.discussion.enabled} onChange={v => update(d => void (d.triggers.discussion.enabled = v))} />
        {t.discussion.enabled && (
          <>
            <SliderRow title="Шанс на сообщение" value={t.discussion.chance} min={0} max={100} step={0.5} format={formatPercent} onChange={v => update(d => void (d.triggers.discussion.chance = v))} />
            <CooldownRow title="Не чаще чем раз в" value={t.discussion.cooldownSec} max={86_400} onChange={v => update(d => void (d.triggers.discussion.cooldownSec = v))} />
          </>
        )}
        <ToggleRow title="Оживлять тишину" checked={t.idleRevive.enabled} onChange={v => update(d => void (d.triggers.idleRevive.enabled = v))} />
        {t.idleRevive.enabled && (
          <NumberRow title="Если тихо дольше" value={t.idleRevive.idleMinutes} min={5} max={10_080} suffix="мин" onChange={v => update(d => void (d.triggers.idleRevive.idleMinutes = v))} />
        )}
      </Section>

      <Section title="Участники" footer="Чтобы видеть вход и выход участников в больших группах, боту нужны права администратора.">
        <ToggleRow title="Встречать новичков" checked={t.join.enabled} onChange={v => update(d => void (d.triggers.join.enabled = v))} />
        <ToggleRow title="Провожать ушедших" checked={t.leave.enabled} onChange={v => update(d => void (d.triggers.leave.enabled = v))} />
      </Section>

      <Section title="Реакции" footer="Бот ставит эмодзи-реакции на сообщения. Не тратит лимит и не обращается к нейросети.">
        <ToggleRow title="Ставить реакции" checked={t.reactions.enabled} onChange={v => update(d => void (d.triggers.reactions.enabled = v))} />
        {t.reactions.enabled && (
          <>
            <SliderRow title="Шанс на сообщение" value={t.reactions.chance} min={0} max={100} format={formatPercent} onChange={v => update(d => void (d.triggers.reactions.chance = v))} />
            <CooldownRow title="Не чаще чем раз в" value={t.reactions.cooldownSec} max={3600} onChange={v => update(d => void (d.triggers.reactions.cooldownSec = v))} />
            <Row title="Набор реакций" hint={`Выбрано ${t.reactions.emojis.length}, максимум 30`} stacked>
              <div className="emoji-grid">
                {reactions.map(emoji => {
                  const selected = t.reactions.emojis.includes(emoji as never);
                  return (
                    <button
                      key={emoji}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        update(d => {
                          const list = d.triggers.reactions.emojis as string[];
                          if (selected) {
                            if (list.length > 1) list.splice(list.indexOf(emoji), 1);
                          } else if (list.length < 30) {
                            list.push(emoji);
                          }
                        })
                      }
                    >
                      {emoji}
                    </button>
                  );
                })}
              </div>
            </Row>
          </>
        )}
      </Section>

      <Section
        title="Стикеры и гифки"
        footer="Бот иногда отвечает стикером или гифкой. Чтобы пополнить коллекцию, админ отвечает в чате командой /addsticker на нужный стикер или гифку."
      >
        <ToggleRow title="Отвечать стикерами" checked={t.stickers.enabled} onChange={v => update(d => void (d.triggers.stickers.enabled = v))} />
        {t.stickers.enabled && (
          <>
            <SliderRow title="Шанс на сообщение" value={t.stickers.chance} min={0} max={100} step={0.5} format={formatPercent} onChange={v => update(d => void (d.triggers.stickers.chance = v))} />
            <CooldownRow title="Не чаще чем раз в" value={t.stickers.cooldownSec} max={86_400} onChange={v => update(d => void (d.triggers.stickers.cooldownSec = v))} />
          </>
        )}
        {t.stickers.items.length === 0 && <Row title={<span className="muted">Коллекция пуста. Пополните её командой /addsticker в чате.</span>} />}
        {t.stickers.items.map((item, index) => (
          <Row
            key={item.fileId}
            icon={<span className="avatar">{item.kind === 'sticker' ? item.emoji || '🖼' : '🎞'}</span>}
            title={item.kind === 'sticker' ? 'Стикер' : 'Гифка'}
            hint={<span className="mono">…{item.fileId.slice(-10)}</span>}
          >
            <button className="btn small secondary" disabled={media.busy} onClick={() => media.run(() => api.testMedia(ctx.chatId, item), 'Отправлено в чат')}>
              В чат
            </button>
            <button className="btn small danger" onClick={() => update(d => void d.triggers.stickers.items.splice(index, 1))}>
              ✕
            </button>
          </Row>
        ))}
      </Section>

      <Section title="Команды" footer="Команды доступны всем участникам чата.">
        <ToggleRow title="/roast — прожарка" checked={c.roast} onChange={v => update(d => void (d.commands.roast = v))} />
        <ToggleRow title="/battle — баттл с голосованием" checked={c.battle} onChange={v => update(d => void (d.commands.battle = v))} />
        <ToggleRow title="/verdict — оценка сообщения" checked={c.verdict} onChange={v => update(d => void (d.commands.verdict = v))} />
        <ToggleRow
          title="/rate — оценка картинки или сообщения"
          hint={ctx.session.catalog.supportsImages ? undefined : 'Картинки не поддерживаются: не задан AI_VISION_MODEL'}
          checked={c.rate}
          onChange={v => update(d => void (d.commands.rate = v))}
        />
        <ToggleRow title="/clown — клоун дня" checked={c.clown} onChange={v => update(d => void (d.commands.clown = v))} />
        <ToggleRow title="/whoami — что бот знает о тебе" checked={c.whoami} onChange={v => update(d => void (d.commands.whoami = v))} />
        <ToggleRow title="/ask — вопрос боту" checked={c.ask} onChange={v => update(d => void (d.commands.ask = v))} />
        <CooldownRow title="Пауза для одного участника" value={c.userCooldownSec} max={3600} onChange={v => update(d => void (d.commands.userCooldownSec = v))} />
      </Section>
    </>
  );
}
