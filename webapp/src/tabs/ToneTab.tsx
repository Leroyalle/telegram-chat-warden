import { HUMOR_STYLES, LANGUAGES, PROFANITY_MODES, RESPONSE_LENGTHS } from '../../../src/domain/chat/chat-options';
import { Row, Section, Segmented, SliderRow, ToggleRow } from '../components/ui';
import type { SettingsTabProps } from '../screens/ChatScreen';

const TOXICITY_LABELS = ['', 'Добряк', 'Подкольщик', 'Язва', 'Токсик', 'Прожарка'];

const PROFANITY_LABELS: Record<(typeof PROFANITY_MODES)[number], string> = {
  none: 'Без мата',
  mild: 'Умеренно',
  full: 'Без цензуры',
};
const HUMOR_LABELS: Record<(typeof HUMOR_STYLES)[number], string> = {
  sarcastic: 'Сарказм',
  absurd: 'Абсурд',
  dry: 'Сухой',
  dark: 'Чёрный',
  wholesome: 'Добрый',
};
const LENGTH_LABELS: Record<(typeof RESPONSE_LENGTHS)[number], string> = {
  short: 'Коротко',
  medium: 'Средне',
  long: 'Развёрнуто',
};
const LANGUAGE_LABELS: Record<(typeof LANGUAGES)[number], string> = {
  auto: 'Авто',
  ru: 'Рус',
  en: 'Eng',
  uk: 'Укр',
};

const options = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
  values.map(value => ({ value, label: labels[value] }));

export function ToneTab({ settings, update }: SettingsTabProps) {
  const { tone } = settings;
  return (
    <>
      <Section title="Дерзость" footer="Насколько жёстко бот подкалывает. Для защищённых участников тон всегда мягкий.">
        <SliderRow
          title="Уровень токсичности"
          value={tone.toxicity}
          min={1}
          max={5}
          format={value => `${value} · ${TOXICITY_LABELS[value]}`}
          onChange={value => update(d => void (d.tone.toxicity = value))}
        />
        <Row title="Мат" stacked>
          <Segmented
            value={tone.profanity}
            options={options(PROFANITY_MODES, PROFANITY_LABELS)}
            onChange={value => update(d => void (d.tone.profanity = value))}
          />
        </Row>
      </Section>

      <Section title="Стиль">
        <Row title="Юмор" stacked>
          <Segmented
            value={tone.humor}
            options={options(HUMOR_STYLES, HUMOR_LABELS)}
            onChange={value => update(d => void (d.tone.humor = value))}
          />
        </Row>
        <Row title="Длина ответов" stacked>
          <Segmented
            value={tone.length}
            options={options(RESPONSE_LENGTHS, LENGTH_LABELS)}
            onChange={value => update(d => void (d.tone.length = value))}
          />
        </Row>
        <Row title="Язык" stacked>
          <Segmented
            value={tone.language}
            options={options(LANGUAGES, LANGUAGE_LABELS)}
            onChange={value => update(d => void (d.tone.language = value))}
          />
        </Row>
        <ToggleRow title="Эмодзи в ответах" checked={tone.emoji} onChange={value => update(d => void (d.tone.emoji = value))} />
      </Section>

      <Section
        title="Свои указания"
        footer="Добавляются к промпту персоны. Например: «Все в чате — программисты, шути про баги и дедлайны»."
      >
        <Row title="Дополнительные инструкции" hint={`${tone.customInstructions.length}/1500`} stacked>
          <textarea
            className="textarea"
            maxLength={1500}
            value={tone.customInstructions}
            placeholder="Контекст чата, внутренние мемы, запретные темы…"
            onChange={event => update(d => void (d.tone.customInstructions = event.target.value))}
          />
        </Row>
      </Section>
    </>
  );
}
