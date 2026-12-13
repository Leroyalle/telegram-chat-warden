import { useState } from 'react';
import { applyPatch, SETTINGS_PRESETS, type SettingsPatch } from '../../../src/domain/chat/presets';
import { api, type ChatSettings } from '../api';
import { errorMessage, useAction, useAsync, useToast } from '../hooks';
import type { SettingsTabProps } from '../screens/ChatScreen';
import { confirm } from '../telegram';
import { Row, Section } from './ui';

/**
 * Presets, copying from another chat, and JSON export/import. Everything lands in the
 * draft, so admins review the result and press "Save" themselves.
 */
export function SettingsTransfer({ settings, update, ctx }: SettingsTabProps) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [importText, setImportText] = useState('');
  const [exported, setExported] = useState<string | null>(null);
  const chats = useAsync(() => api.chats(), []);
  const otherChats = (chats.data ?? []).filter(chat => chat.id !== ctx.chatId);
  const availablePersonas = new Set(ctx.details.personas.map(persona => persona.id));

  /** Replaces the draft, keeping what must not move between chats or be changed by chat admins. */
  const replaceDraft = (incoming: ChatSettings, keepPeople: boolean) =>
    update(draft => {
      const next: ChatSettings = structuredClone(incoming);
      if (!availablePersonas.has(next.personaId)) next.personaId = draft.personaId;
      if (keepPeople) next.people = draft.people;
      if (!ctx.isSuperAdmin) {
        next.model.override = draft.model.override;
        next.access = draft.access;
      }
      Object.assign(draft, next);
    });

  const applyPreset = async (presetId: string) => {
    const preset = SETTINGS_PRESETS.find(item => item.id === presetId)!;
    if (!(await confirm(`Применить пресет «${preset.name}»? Изменения попадут в черновик — проверьте и сохраните.`))) return;
    update(draft => void Object.assign(draft, applyPatch(draft, preset.patch)));
    toast('Пресет применён к черновику');
  };

  const copyFrom = async (chatId: number) => {
    const source = otherChats.find(chat => chat.id === chatId);
    if (!source || !(await confirm(`Скопировать настройки из «${source.title}»? Списки мишеней и защищённых останутся как есть.`))) return;
    const details = await run(() => api.chat(chatId));
    if (details) {
      replaceDraft(details.chat.settings, true);
      toast('Настройки скопированы в черновик');
    }
  };

  const exportJson = async () => {
    const json = JSON.stringify(settings, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      toast('JSON скопирован в буфер обмена');
      setExported(null);
    } catch {
      // Clipboard access is often blocked in webviews: show the text to copy by hand.
      setExported(json);
    }
  };

  const importJson = () => {
    try {
      const parsed = JSON.parse(importText) as SettingsPatch;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('Ожидался JSON-объект');
      replaceDraft(applyPatch<ChatSettings>(ctx.session.catalog.defaultSettings, parsed), false);
      setImportText('');
      toast('Импортировано в черновик. Проверьте и сохраните.');
    } catch (error) {
      toast(`Не удалось импортировать: ${errorMessage(error)}`, 'error');
    }
  };

  return (
    <>
      <Section title="Пресеты" footer="Пресет меняет характер и поведение, но не трогает людей, темы, стикеры и доступ.">
        {SETTINGS_PRESETS.map(preset => (
          <Row
            key={preset.id}
            icon={<span className="avatar">{preset.emoji}</span>}
            title={preset.name}
            hint={preset.description}
            onClick={() => applyPreset(preset.id)}
            chevron
          />
        ))}
      </Section>

      <Section title="Перенос настроек">
        {otherChats.length > 0 && (
          <Row title="Скопировать из другого чата" stacked>
            <select
              className="select"
              value=""
              disabled={busy}
              onChange={event => event.target.value && copyFrom(Number(event.target.value))}
            >
              <option value="">Выберите чат…</option>
              {otherChats.map(chat => (
                <option key={chat.id} value={chat.id}>
                  {chat.title}
                </option>
              ))}
            </select>
          </Row>
        )}
        <Row title="Экспорт в JSON" hint="Резервная копия или перенос в другого бота">
          <button className="btn small secondary" onClick={exportJson}>
            Скопировать
          </button>
        </Row>
        {exported && (
          <Row title="Скопируйте вручную" stacked>
            <textarea className="textarea mono" readOnly value={exported} onFocus={event => event.target.select()} />
          </Row>
        )}
        <Row title="Импорт из JSON" stacked>
          <textarea
            className="textarea mono"
            placeholder="Вставьте сюда экспортированный JSON"
            value={importText}
            onChange={event => setImportText(event.target.value)}
          />
          <button className="btn small secondary" disabled={!importText.trim()} onClick={importJson}>
            Импортировать в черновик
          </button>
        </Row>
      </Section>
    </>
  );
}
