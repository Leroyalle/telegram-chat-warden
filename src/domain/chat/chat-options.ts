/** Enumerations behind chat settings. Dependency-free so the admin web app can import them cheaply. */

/** Reactions Telegram accepts from bots without Premium. */
export const ALLOWED_REACTIONS = [
  '👍', '👎', '❤', '🔥', '🥰', '👏', '😁', '🤔', '🤯', '😱', '🤬', '😢', '🎉', '🤩', '🤮', '💩',
  '🙏', '👌', '🕊', '🤡', '🥱', '🥴', '😍', '🐳', '❤‍🔥', '🌚', '🌭', '💯', '🤣', '⚡', '🍌', '🏆',
  '💔', '🤨', '😐', '🍓', '🍾', '💋', '🖕', '😈', '😴', '😭', '🤓', '👻', '👨‍💻', '👀', '🎃', '🙈',
  '😇', '😨', '🤝', '✍', '🤗', '🫡', '🎅', '🎄', '☃', '💅', '🤪', '🗿', '🆒', '💘', '🙉', '🦄',
  '😘', '💊', '🙊', '😎', '👾', '🤷‍♂', '🤷', '🤷‍♀', '😡',
] as const;

export const TOXICITY_LEVELS = [1, 2, 3, 4, 5] as const;
export const PROFANITY_MODES = ['none', 'mild', 'full'] as const;
export const RESPONSE_LENGTHS = ['short', 'medium', 'long'] as const;
export const LANGUAGES = ['auto', 'ru', 'en', 'uk'] as const;
export const HUMOR_STYLES = ['sarcastic', 'absurd', 'dry', 'dark', 'wholesome'] as const;

export type Profanity = (typeof PROFANITY_MODES)[number];
export type ResponseLength = (typeof RESPONSE_LENGTHS)[number];
export type Language = (typeof LANGUAGES)[number];
export type HumorStyle = (typeof HUMOR_STYLES)[number];

export const MEDIA_KINDS = ['sticker', 'animation'] as const;
export const FLOOD_ACTIONS = ['warn', 'delete', 'mute'] as const;
export const LINK_ACTIONS = ['warn', 'delete'] as const;
/** 0 = Sunday, matching Date#getDay. */
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

export type MediaKind = (typeof MEDIA_KINDS)[number];
export type FloodAction = (typeof FLOOD_ACTIONS)[number];
export type LinkAction = (typeof LINK_ACTIONS)[number];
