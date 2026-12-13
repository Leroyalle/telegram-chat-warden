import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { PREVIEW_SCENARIOS } from '../../application/services/panel.service.js';
import { SCHEDULED_JOBS } from '../../application/services/scheduler.service.js';
import type { Application } from '../../composition.js';
import type { Chat } from '../../domain/chat/chat.js';
import {
  ALLOWED_REACTIONS,
  defaultChatSettings,
  mediaItemSchema,
  parseChatSettings,
} from '../../domain/chat/chat-settings.js';
import { displayName } from '../../domain/member/member.js';
import { ForbiddenError } from '../../shared/errors.js';
import { DAY } from '../../shared/time.js';
import { currentAuth, rateLimit } from './middleware.js';

export interface ApiDeps {
  app: Application;
  defaultModel: string;
  supportsImages: boolean;
  now: () => number;
}

const chatIdParam = z.object({ chatId: z.coerce.number().int() });
const personaIdParam = z.object({ personaId: z.string().min(1).max(100) });

const pauseBody = z.object({ minutes: z.number().int().min(1).max(10_080) });
const sayBody = z.object({ text: z.string().trim().min(1).max(4096) });
const roastBody = z.object({ userId: z.number().int() });
const discussionBody = z.object({ topicId: z.string().max(64).nullable().default(null) });
const previewBody = z.object({
  scenario: z.enum(PREVIEW_SCENARIOS).default('mention'),
  text: z.string().max(1000).default(''),
  name: z.string().max(64).default(''),
  settings: z.unknown().optional(),
});
const userIdParam = z.object({ userId: z.coerce.number().int() });
const jobParam = z.object({ job: z.enum(SCHEDULED_JOBS as [string, ...string[]]) });
const notesBody = z.object({ notes: z.array(z.string().max(500)).max(50) });
const membersQuery = z.object({
  q: z.string().max(64).default(''),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const toChatDto = (chat: Chat, now: number) => ({
  id: chat.id,
  title: chat.title,
  type: chat.type,
  status: chat.status,
  enabled: chat.settings.enabled,
  pausedUntil: chat.isPaused(now) ? chat.pausedUntil : null,
  personaId: chat.settings.personaId,
  updatedAt: chat.updatedAt,
});

export function createApiRouter(deps: ApiDeps): Router {
  const router = Router();
  const { chats, personas, access, panel, audit, memory, scheduler, repositories } = deps.app;

  const userKey = (_req: Request, res: Response) => String(currentAuth(res).user.id);
  const actionLimit = rateLimit(15, undefined, userKey);
  router.use(rateLimit(180, undefined, userKey));

  const chatFor = async (req: Request, res: Response) => {
    const { chatId } = chatIdParam.parse(req.params);
    return access.requireChat(currentAuth(res).user.id, chatId);
  };
  const requireSuper = (res: Response) => access.requireSuperAdmin(currentAuth(res).user.id);
  const chatDetails = (chat: Chat) => ({
    chat: { ...toChatDto(chat, deps.now()), settings: chat.settings },
    personas: personas.listAvailable(chat.id),
  });

  // ---- Session & catalog ----------------------------------------------------

  router.get('/me', (_req, res) => {
    const { user } = currentAuth(res);
    res.json({ user, isSuperAdmin: access.isSuperAdmin(user.id) });
  });

  router.get('/catalog', (_req, res) => {
    res.json({
      reactions: ALLOWED_REACTIONS,
      previewScenarios: PREVIEW_SCENARIOS,
      defaultModel: deps.defaultModel,
      supportsImages: deps.supportsImages,
      defaultSettings: defaultChatSettings(),
    });
  });

  // ---- Chats ----------------------------------------------------------------

  router.get('/chats', async (_req, res) => {
    const list = await access.manageableChats(currentAuth(res).user.id);
    const now = deps.now();
    res.json(list.map(chat => toChatDto(chat, now)));
  });

  router.get('/chats/:chatId', async (req, res) => {
    res.json(chatDetails(await chatFor(req, res)));
  });

  router.put('/chats/:chatId/settings', async (req, res) => {
    const chat = await chatFor(req, res);
    const { user, actor } = currentAuth(res);
    const settings = parseChatSettings(req.body);
    // Chat admins must not be able to lock themselves (and other admins) out.
    if (!settings.access.allowChatAdmins && !access.isSuperAdmin(user.id)) {
      throw new ForbiddenError('Отключить доступ админам чата может только глобальный администратор');
    }
    if (settings.model.override !== chat.settings.model.override && !access.isSuperAdmin(user.id)) {
      throw new ForbiddenError('Модель может менять только глобальный администратор');
    }
    res.json(chatDetails(chats.updateSettings(chat.id, settings, actor)));
  });

  router.post('/chats/:chatId/settings/reset', async (req, res) => {
    const chat = await chatFor(req, res);
    res.json(chatDetails(chats.resetSettings(chat.id, currentAuth(res).actor)));
  });

  router.post('/chats/:chatId/pause', async (req, res) => {
    const chat = await chatFor(req, res);
    const { minutes } = pauseBody.parse(req.body);
    res.json(chatDetails(chats.pause(chat.id, minutes, currentAuth(res).actor)));
  });

  router.post('/chats/:chatId/resume', async (req, res) => {
    const chat = await chatFor(req, res);
    res.json(chatDetails(chats.resume(chat.id, currentAuth(res).actor)));
  });

  router.delete('/chats/:chatId', async (req, res) => {
    requireSuper(res);
    const chat = await chatFor(req, res);
    chats.forget(chat.id, currentAuth(res).actor);
    deps.app.responder.forgetChat(chat.id);
    res.status(204).end();
  });

  router.get('/chats/:chatId/members', async (req, res) => {
    const chat = await chatFor(req, res);
    const { q, limit } = membersQuery.parse(req.query);
    const members = repositories.members.search(chat.id, q, limit);
    const noteCounts = memory.countsByUser(chat.id);
    res.json(
      members.map(member => ({ ...member, displayName: displayName(member), noteCount: noteCounts.get(member.userId) ?? 0 })),
    );
  });

  router.get('/chats/:chatId/members/:userId/notes', async (req, res) => {
    const chat = await chatFor(req, res);
    const { userId } = userIdParam.parse(req.params);
    res.json(memory.list(chat.id, userId));
  });

  router.put('/chats/:chatId/members/:userId/notes', async (req, res) => {
    const chat = await chatFor(req, res);
    const { userId } = userIdParam.parse(req.params);
    const { notes } = notesBody.parse(req.body);
    res.json(memory.replace(chat, userId, notes, currentAuth(res).actor));
  });

  router.get('/chats/:chatId/diagnostics', async (req, res) => {
    res.json(await panel.diagnostics(await chatFor(req, res)));
  });

  router.get('/chats/:chatId/stats', async (req, res) => {
    res.json(panel.stats(await chatFor(req, res)));
  });

  router.get('/chats/:chatId/audit', async (req, res) => {
    const chat = await chatFor(req, res);
    res.json(audit.list(chat.id, 100));
  });

  // ---- Actions --------------------------------------------------------------

  router.post('/chats/:chatId/preview', actionLimit, async (req, res) => {
    const chat = await chatFor(req, res);
    const body = previewBody.parse(req.body);
    const { user, actor } = currentAuth(res);
    if (body.settings !== undefined && !access.isSuperAdmin(user.id)) {
      // Previews are paid for by the bot owner: chat admins can't try out other models.
      const draft = parseChatSettings(body.settings);
      body.settings = { ...draft, model: { ...draft.model, override: chat.settings.model.override } };
    }
    res.json({ text: await panel.preview(chat, body, actor) });
  });

  router.post('/chats/:chatId/say', actionLimit, async (req, res) => {
    const chat = await chatFor(req, res);
    await panel.say(chat, sayBody.parse(req.body).text, currentAuth(res).actor);
    res.status(204).end();
  });

  router.post('/chats/:chatId/roast', actionLimit, async (req, res) => {
    const chat = await chatFor(req, res);
    const { userId } = roastBody.parse(req.body);
    res.json({ text: await panel.roastMember(chat, userId, currentAuth(res).actor) });
  });

  router.post('/chats/:chatId/discussion', actionLimit, async (req, res) => {
    const chat = await chatFor(req, res);
    const { topicId } = discussionBody.parse(req.body ?? {});
    res.json({ text: await panel.startDiscussion(chat, topicId, currentAuth(res).actor) });
  });

  router.post('/chats/:chatId/schedule/:job/run', actionLimit, async (req, res) => {
    const chat = await chatFor(req, res);
    const { job } = jobParam.parse(req.params);
    res.json({ text: await scheduler.runNow(chat, job as (typeof SCHEDULED_JOBS)[number], currentAuth(res).actor) });
  });

  router.post('/chats/:chatId/media/test', actionLimit, async (req, res) => {
    const chat = await chatFor(req, res);
    await panel.testMedia(chat, mediaItemSchema.parse(req.body), currentAuth(res).actor);
    res.status(204).end();
  });

  // ---- Chat-scoped personas -------------------------------------------------

  router.post('/chats/:chatId/personas', async (req, res) => {
    const chat = await chatFor(req, res);
    res.status(201).json(personas.create(chat.id, req.body, currentAuth(res).actor));
  });

  router.put('/chats/:chatId/personas/:personaId', async (req, res) => {
    const chat = await chatFor(req, res);
    const { personaId } = personaIdParam.parse(req.params);
    res.json(personas.update(chat.id, personaId, req.body, currentAuth(res).actor));
  });

  router.delete('/chats/:chatId/personas/:personaId', async (req, res) => {
    const chat = await chatFor(req, res);
    const { personaId } = personaIdParam.parse(req.params);
    personas.delete(chat.id, personaId, currentAuth(res).actor);
    res.status(204).end();
  });

  // ---- Global administration (super admins) ---------------------------------

  router.get('/global/overview', (_req, res) => {
    requireSuper(res);
    const now = deps.now();
    const all = chats.list();
    res.json({
      chats: { total: all.length, active: all.filter(chat => chat.status === 'active').length },
      week: repositories.activity.stats(null, now - 7 * DAY, 'UTC'),
      month: repositories.activity.stats(null, now - 30 * DAY, 'UTC'),
      audit: audit.list(null, 50),
    });
  });

  router.get('/global/personas', (_req, res) => {
    requireSuper(res);
    res.json(personas.listAvailable(null));
  });

  router.post('/global/personas', (req, res) => {
    requireSuper(res);
    res.status(201).json(personas.create(null, req.body, currentAuth(res).actor));
  });

  router.put('/global/personas/:personaId', (req, res) => {
    requireSuper(res);
    const { personaId } = personaIdParam.parse(req.params);
    res.json(personas.update(null, personaId, req.body, currentAuth(res).actor));
  });

  router.delete('/global/personas/:personaId', (req, res) => {
    requireSuper(res);
    const { personaId } = personaIdParam.parse(req.params);
    personas.delete(null, personaId, currentAuth(res).actor);
    res.status(204).end();
  });

  return router;
}
