import type { ChatSettings } from '../../src/domain/chat/chat-settings';
import { getInitData } from './telegram';

export type { ChatSettings };

export interface ChatSummary {
  id: number;
  title: string;
  type: string;
  status: 'active' | 'left';
  enabled: boolean;
  pausedUntil: number | null;
  personaId: string;
  updatedAt: number;
}

export interface Persona {
  id: string;
  name: string;
  emoji: string;
  description: string;
  prompt: string;
  chatId: number | null;
  builtin: boolean;
}

export type PersonaDraft = Pick<Persona, 'name' | 'emoji' | 'description' | 'prompt'>;

export interface ChatDetails {
  chat: ChatSummary & { settings: ChatSettings };
  personas: Persona[];
}

export interface Member {
  userId: number;
  username: string | null;
  firstName: string;
  lastName: string | null;
  displayName: string;
  messageCount: number;
  lastSeenAt: number;
  leftAt: number | null;
  noteCount?: number;
}

export interface MemberNote {
  id: number;
  text: string;
  createdAt: number;
}

export interface MediaItem {
  fileId: string;
  kind: 'sticker' | 'animation';
  emoji: string;
}

export interface Diagnostics {
  permissions: { isAdmin: boolean; canDeleteMessages: boolean; canRestrictMembers: boolean; seesAllMessages: boolean } | null;
  permissionsError: string | null;
  decisions: { at: number; trigger: string; reason: string; userId: number | null }[];
  counts: Record<string, number>;
}

export type ScheduledJob = 'morning_roast' | 'daily_summary' | 'weekly_nomination';

export interface ActivityStats {
  total: number;
  failed: number;
  avgLatencyMs: number | null;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  byKind: Record<string, number>;
  byDay: { day: string; count: number }[];
}

export interface ChatStats {
  messagesToday: number;
  dailyLimit: number;
  spentThisMonthUsd: number;
  monthlyBudgetUsd: number;
  membersTracked: number;
  week: ActivityStats;
  month: ActivityStats;
  topTalkers: Member[];
  mostRoasted: (Member & { roastCount: number })[];
  byHour: { hour: number; count: number }[];
}

export interface AuditEntry {
  id: number;
  chatId: number | null;
  actorId: number;
  actorName: string;
  action: string;
  details: string | null;
  createdAt: number;
}

export interface Catalog {
  reactions: string[];
  previewScenarios: string[];
  defaultModel: string;
  supportsImages: boolean;
  defaultSettings: ChatSettings;
}

export interface Me {
  user: { id: number; first_name: string; username?: string };
  isSuperAdmin: boolean;
}

export interface GlobalOverview {
  chats: { total: number; active: number };
  week: ActivityStats;
  month: ActivityStats;
  audit: AuditEntry[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly issues: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: {
      authorization: `tma ${getInitData()}`,
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, payload?.message ?? `Ошибка ${response.status}`, payload?.issues ?? []);
  }
  return payload as T;
}

const chat = (id: number) => `/chats/${id}`;

export const api = {
  me: () => request<Me>('GET', '/me'),
  catalog: () => request<Catalog>('GET', '/catalog'),
  chats: () => request<ChatSummary[]>('GET', '/chats'),
  chat: (id: number) => request<ChatDetails>('GET', chat(id)),
  saveSettings: (id: number, settings: ChatSettings) => request<ChatDetails>('PUT', `${chat(id)}/settings`, settings),
  resetSettings: (id: number) => request<ChatDetails>('POST', `${chat(id)}/settings/reset`),
  pause: (id: number, minutes: number) => request<ChatDetails>('POST', `${chat(id)}/pause`, { minutes }),
  resume: (id: number) => request<ChatDetails>('POST', `${chat(id)}/resume`),
  forget: (id: number) => request<void>('DELETE', chat(id)),
  members: (id: number, q: string) => request<Member[]>('GET', `${chat(id)}/members?q=${encodeURIComponent(q)}`),
  stats: (id: number) => request<ChatStats>('GET', `${chat(id)}/stats`),
  audit: (id: number) => request<AuditEntry[]>('GET', `${chat(id)}/audit`),
  preview: (id: number, body: { scenario: string; text: string; name: string; settings: ChatSettings }) =>
    request<{ text: string }>('POST', `${chat(id)}/preview`, body),
  say: (id: number, text: string) => request<void>('POST', `${chat(id)}/say`, { text }),
  roast: (id: number, userId: number) => request<{ text: string }>('POST', `${chat(id)}/roast`, { userId }),
  discussion: (id: number, topicId: string | null) =>
    request<{ text: string }>('POST', `${chat(id)}/discussion`, { topicId }),
  notes: (id: number, userId: number) => request<MemberNote[]>('GET', `${chat(id)}/members/${userId}/notes`),
  saveNotes: (id: number, userId: number, notes: string[]) =>
    request<MemberNote[]>('PUT', `${chat(id)}/members/${userId}/notes`, { notes }),
  diagnostics: (id: number) => request<Diagnostics>('GET', `${chat(id)}/diagnostics`),
  runJob: (id: number, job: ScheduledJob) => request<{ text: string }>('POST', `${chat(id)}/schedule/${job}/run`),
  testMedia: (id: number, item: MediaItem) => request<void>('POST', `${chat(id)}/media/test`, item),
  createPersona: (id: number, draft: PersonaDraft) => request<Persona>('POST', `${chat(id)}/personas`, draft),
  updatePersona: (id: number, personaId: string, draft: PersonaDraft) =>
    request<Persona>('PUT', `${chat(id)}/personas/${personaId}`, draft),
  deletePersona: (id: number, personaId: string) => request<void>('DELETE', `${chat(id)}/personas/${personaId}`),
  overview: () => request<GlobalOverview>('GET', '/global/overview'),
  globalPersonas: () => request<Persona[]>('GET', '/global/personas'),
  createGlobalPersona: (draft: PersonaDraft) => request<Persona>('POST', '/global/personas', draft),
  updateGlobalPersona: (personaId: string, draft: PersonaDraft) =>
    request<Persona>('PUT', `/global/personas/${personaId}`, draft),
  deleteGlobalPersona: (personaId: string) => request<void>('DELETE', `/global/personas/${personaId}`),
};
