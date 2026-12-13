import 'dotenv/config';
import type { Server } from 'node:http';
import { resolve } from 'node:path';
import { Telegraf } from 'telegraf';
import { loadConfig } from './config/env.js';
import { createApplication } from './composition.js';
import { openDatabase } from './infrastructure/db/database.js';
import { createHttpApp } from './infrastructure/http/app.js';
import { OpenRouterPricing } from './infrastructure/llm/openrouter-pricing.js';
import { OpenRouterLanguageModel } from './infrastructure/llm/openrouter.language-model.js';
import { BackgroundTasks } from './infrastructure/telegram/background-tasks.js';
import { TelegramBot } from './infrastructure/telegram/telegram-bot.js';
import { TelegramGateway } from './infrastructure/telegram/telegram-gateway.js';
import { createLogger } from './shared/logger.js';
import { DAY, MINUTE } from './shared/time.js';

const ACTIVITY_RETENTION_MS = 90 * DAY;
const SHUTDOWN_GRACE_MS = 10_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL, config.NODE_ENV === 'development');
  const now = () => Date.now();

  const db = openDatabase(config.DATABASE_PATH, logger);
  const telegraf = new Telegraf(config.BOT_TOKEN, { handlerTimeout: 30_000 });
  const gateway = new TelegramGateway(telegraf.telegram, logger);
  const llm = new OpenRouterLanguageModel(
    {
      apiKey: config.AI_API_KEY,
      model: config.AI_MODEL,
      fallbackModels: config.AI_FALLBACK_MODELS,
      visionModel: config.AI_VISION_MODEL,
      timeoutMs: config.AI_TIMEOUT_MS,
    },
    new OpenRouterPricing(logger),
    logger,
  );

  const app = createApplication({ db, gateway, llm, superAdminIds: config.ADMIN_IDS, logger, now });
  const tasks = new BackgroundTasks(logger);
  const bot = new TelegramBot({
    bot: telegraf,
    chats: app.chats,
    responder: app.responder,
    games: app.games,
    notifier: app.notifier,
    botUsers: app.repositories.botUsers,
    access: app.access,
    personas: app.personas,
    tasks,
    panel: { service: app.panel, webAppUrl: config.WEBAPP_URL, webAppShortName: config.WEBAPP_SHORT_NAME },
    logger,
    now,
  });

  let ready = false;
  const http = createHttpApp(
    {
      botToken: config.BOT_TOKEN,
      initDataMaxAgeSec: config.INIT_DATA_MAX_AGE_SEC,
      trustProxy: config.TRUST_PROXY,
      webAppDir: resolve('dist/webapp'),
      logger,
      isReady: () => ready,
    },
    { app, defaultModel: llm.defaultModel, supportsImages: llm.supportsImages, now },
  );
  const server: Server = await new Promise((resolveServer, rejectServer) => {
    // Express 5 calls the listen callback with an error (e.g. EADDRINUSE) instead of emitting it.
    const instance = http.listen(config.PORT, error => (error ? rejectServer(error) : resolveServer(instance)));
  });
  logger.info({ port: config.PORT }, 'HTTP server listening');

  await bot.start();
  ready = true;

  if (config.ADMIN_IDS.length === 0) {
    logger.warn('ADMIN_IDS is empty: only Telegram chat admins will be able to use the panel');
  }

  const minuteTimer = setInterval(() => {
    tasks.run('idle-revive', () => app.responder.reviveIdleChats());
    tasks.run('scheduler', () => app.scheduler.tick());
  }, MINUTE);
  const purge = () => {
    app.repositories.jobs.purgeOlderThan(now() - ACTIVITY_RETENTION_MS);
    const removed = app.repositories.activity.purgeOlderThan(now() - ACTIVITY_RETENTION_MS);
    if (removed) logger.info({ removed }, 'Purged old activity records');
  };
  purge();
  const purgeTimer = setInterval(purge, DAY);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    ready = false;
    clearInterval(minuteTimer);
    clearInterval(purgeTimer);
    bot.stop(signal);
    await new Promise(resolveClose => server.close(resolveClose));
    await tasks.drain(SHUTDOWN_GRACE_MS);
    db.close();
    logger.info('Bye');
    process.exit(process.exitCode ?? 0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', error => logger.error({ err: error }, 'Unhandled promise rejection'));
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
