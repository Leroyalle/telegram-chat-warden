import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHttpApp } from '../src/infrastructure/http/app.js';
import { signInitData } from '../src/infrastructure/http/telegram-init-data.js';
import { createHarness, GROUP } from './harness.js';

const TOKEN = '1:test';
const SUPER = 1;
const CHAT_ADMIN = 2;
const STRANGER = 3;

describe('admin API', () => {
  let h: ReturnType<typeof createHarness>;
  let server: Server;
  let base: string;

  const auth = (userId: number) =>
    `tma ${signInitData(
      { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: userId, first_name: `U${userId}` }) },
      TOKEN,
    )}`;
  const call = (path: string, userId: number | null, init: RequestInit = {}) =>
    fetch(`${base}/api${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(userId !== null && { authorization: auth(userId) }) },
    });

  beforeEach(async () => {
    h = createHarness([SUPER]);
    h.chats.ensure(GROUP);
    h.gateway.admins.set(GROUP.id, [CHAT_ADMIN]);
    const app = createHttpApp(
      { botToken: TOKEN, initDataMaxAgeSec: 3600, trustProxy: false, webAppDir: '/nonexistent', logger: h.logger, isReady: () => true },
      { app: h.app, defaultModel: 'fake', supportsImages: false, now: () => h.clock.now },
    );
    server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    server.close();
  });

  it('rejects requests without valid init data', async () => {
    expect((await call('/me', null)).status).toBe(401);
    const forged = await fetch(`${base}/api/me`, { headers: { authorization: 'tma user=%7B%7D&hash=' + 'a'.repeat(64) } });
    expect(forged.status).toBe(401);
  });

  it('shows chats only to their admins and super admins', async () => {
    expect(await (await call('/chats', SUPER)).json()).toHaveLength(1);
    expect(await (await call('/chats', CHAT_ADMIN)).json()).toHaveLength(1);
    expect(await (await call('/chats', STRANGER)).json()).toHaveLength(0);
    expect((await call(`/chats/${GROUP.id}`, STRANGER)).status).toBe(403);
  });

  it('validates and saves settings', async () => {
    const details: any = await (await call(`/chats/${GROUP.id}`, CHAT_ADMIN)).json();
    const settings = { ...details.chat.settings, tone: { ...details.chat.settings.tone, toxicity: 5 } };
    const saved = await call(`/chats/${GROUP.id}/settings`, CHAT_ADMIN, { method: 'PUT', body: JSON.stringify(settings) });
    expect(saved.status).toBe(200);
    expect(h.chats.find(GROUP.id)?.settings.tone.toxicity).toBe(5);

    const invalid = await call(`/chats/${GROUP.id}/settings`, CHAT_ADMIN, {
      method: 'PUT',
      body: JSON.stringify({ ...settings, tone: { toxicity: 42 } }),
    });
    expect(invalid.status).toBe(400);
  });

  it('keeps cost and access controls for super admins only', async () => {
    const { chat }: any = await (await call(`/chats/${GROUP.id}`, CHAT_ADMIN)).json();
    const withModel = { ...chat.settings, model: { ...chat.settings.model, override: 'expensive/model' } };
    expect((await call(`/chats/${GROUP.id}/settings`, CHAT_ADMIN, { method: 'PUT', body: JSON.stringify(withModel) })).status).toBe(403);
    expect((await call(`/chats/${GROUP.id}/settings`, SUPER, { method: 'PUT', body: JSON.stringify(withModel) })).status).toBe(200);

    const lockout = { ...chat.settings, access: { allowChatAdmins: false } };
    expect((await call(`/chats/${GROUP.id}/settings`, CHAT_ADMIN, { method: 'PUT', body: JSON.stringify(lockout) })).status).toBe(403);
    expect((await call('/global/overview', CHAT_ADMIN)).status).toBe(403);
    expect((await call('/global/overview', SUPER)).status).toBe(200);
  });

  it('generates previews and posts messages on behalf of the bot', async () => {
    const preview = await call(`/chats/${GROUP.id}/preview`, CHAT_ADMIN, {
      method: 'POST',
      body: JSON.stringify({ scenario: 'mention', text: 'ты кто', name: 'Вася' }),
    });
    expect(await preview.json()).toEqual({ text: 'ответочка' });

    const say = await call(`/chats/${GROUP.id}/say`, CHAT_ADMIN, { method: 'POST', body: JSON.stringify({ text: 'Всем привет' }) });
    expect(say.status).toBe(204);
    expect(h.gateway.sent.at(-1)?.text).toBe('Всем привет');
    expect(h.audit.list(GROUP.id, 10).map(entry => entry.action)).toContain('panel.say');
  });

  it('edits member notes and exposes diagnostics', async () => {
    h.members.recordMessage({ chatId: GROUP.id, userId: 10, username: 'vasya', firstName: 'Вася', lastName: null, at: 1 });
    const put = await call(`/chats/${GROUP.id}/members/10/notes`, CHAT_ADMIN, {
      method: 'PUT',
      body: JSON.stringify({ notes: ['фанат пиццы', '  ', 'фанат пиццы'] }),
    });
    expect(((await put.json()) as any[]).map((note: { text: string }) => note.text)).toEqual(['фанат пиццы']);
    const members: any = await (await call(`/chats/${GROUP.id}/members`, CHAT_ADMIN)).json();
    expect(members[0].noteCount).toBe(1);

    const diagnostics: any = await (await call(`/chats/${GROUP.id}/diagnostics`, CHAT_ADMIN)).json();
    expect(diagnostics.permissions.isAdmin).toBe(true);
    expect(diagnostics.decisions).toEqual([]);
  });

  it('runs scheduled jobs on demand and validates job names', async () => {
    h.members.recordMessage({ chatId: GROUP.id, userId: 10, username: 'vasya', firstName: 'Вася', lastName: null, at: 1 });
    const ok = await call(`/chats/${GROUP.id}/schedule/daily_summary/run`, CHAT_ADMIN, { method: 'POST' });
    expect(ok.status).toBe(200);
    const bad = await call(`/chats/${GROUP.id}/schedule/rm_rf/run`, CHAT_ADMIN, { method: 'POST' });
    expect(bad.status).toBe(400);
  });
});
