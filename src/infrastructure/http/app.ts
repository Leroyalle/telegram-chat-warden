import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { type Express } from 'express';
import type { Logger } from '../../shared/logger.js';
import { type ApiDeps, createApiRouter } from './api-router.js';
import { errorHandler, securityHeaders, telegramAuth } from './middleware.js';

export interface HttpAppOptions {
  botToken: string;
  initDataMaxAgeSec: number;
  trustProxy: boolean;
  webAppDir: string;
  logger: Logger;
  isReady: () => boolean;
}

export function createHttpApp(options: HttpAppOptions, deps: ApiDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy) app.set('trust proxy', 1);
  app.use(securityHeaders);

  app.get('/health', (_req, res) => {
    const ready = options.isReady();
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'starting' });
  });

  app.use(
    '/api',
    express.json({ limit: '128kb' }),
    telegramAuth(options.botToken, options.initDataMaxAgeSec),
    createApiRouter(deps),
  );
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'not_found', message: 'Unknown endpoint' });
  });

  const indexFile = join(options.webAppDir, 'index.html');
  if (existsSync(indexFile)) {
    app.use(
      express.static(options.webAppDir, {
        index: false,
        setHeaders: (res, path) => {
          // Vite fingerprints assets, so they can be cached forever.
          if (path.includes(`${join('/', 'assets', '/')}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
    app.get('/{*path}', (_req, res) => {
      res.set('Cache-Control', 'no-cache').sendFile(indexFile);
    });
  } else {
    options.logger.warn({ dir: options.webAppDir }, 'Admin web app is not built; run `npm run build:webapp`');
  }

  app.use(errorHandler(options.logger));
  return app;
}
