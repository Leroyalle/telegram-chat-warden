/**
 * Runs the admin API and the built web app against an in-memory database with a fake
 * Telegram gateway and a fake language model, so the panel can be explored in a regular
 * browser without a bot token. Usage: npm run build:webapp && npm run dev:panel
 */
import { resolve } from 'node:path';
import { createHttpApp } from '../src/infrastructure/http/app.js';
import { signInitData } from '../src/infrastructure/http/telegram-init-data.js';
import { createHarness, GROUP } from '../test/harness.js';

const TOKEN = '0:dev-panel';
const PORT = Number(process.env.PORT ?? 3100);
const ADMIN = { id: 1, first_name: 'Dev', username: 'dev_admin' };

const h = createHarness([ADMIN.id]);
// The test harness freezes time; the dev panel should follow the wall clock.
h.clock.now = Date.now();
setInterval(() => (h.clock.now = Date.now()), 1000).unref();
h.llm.reply = 'Слышь, это тестовый ответ из фейковой нейросети. Настоящая подключится в бою.';
h.chats.ensure(GROUP);
h.chats.ensure({ id: -1002, title: 'Флудилка', type: 'supergroup' });

const people = [
  { id: 10, username: 'vasya', firstName: 'Вася', lastName: 'Пупкин' },
  { id: 20, username: 'petya', firstName: 'Петя', lastName: null },
  { id: 30, username: null, firstName: 'Аня', lastName: 'К.' },
];
for (const [index, person] of people.entries()) {
  for (let i = 0; i < 30 - index * 10; i++) {
    h.members.recordMessage({ chatId: GROUP.id, userId: person.id, username: person.username, firstName: person.firstName, lastName: person.lastName, at: Date.now() });
    h.repositories.messageStats.record(GROUP.id, person.id, new Date().toISOString().slice(0, 10), (9 + i) % 24);
  }
}
const chat = h.chats.require(GROUP.id);
h.memory.replace(chat, 10, ['вечно опаздывает', 'фанат Шелли в Brawl Stars', 'пишет капсом, когда злится'], { id: 1, name: 'Dev' });
for (let day = 0; day < 7; day++) {
  for (let i = 0; i < 3 + day * 2; i++) {
    h.activity.record({ chatId: GROUP.id, kind: i % 3 ? 'mention' : 'roast', userId: 20, subjectId: 10, success: true, model: 'fake', latencyMs: 900, usage: { promptTokens: 400, completionTokens: 60, costUsd: 0.0004 }, createdAt: Date.now() - day * 86_400_000 });
  }
}

const app = createHttpApp(
  { botToken: TOKEN, initDataMaxAgeSec: 86_400, trustProxy: false, webAppDir: resolve('dist/webapp'), logger: h.logger, isReady: () => true },
  { app: h.app, defaultModel: h.llm.defaultModel, supportsImages: false, now: () => h.clock.now },
);

app.listen(PORT, () => {
  const initData = signInitData({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(ADMIN) }, TOKEN);
  console.log(`Dev panel: http://localhost:${PORT}/#tgWebAppData=${encodeURIComponent(initData)}`);
});
