import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import type { Actor } from '../../application/services/actor.js';
import { DomainError, TooManyRequestsError, UnauthorizedError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import { RateLimiter } from '../../shared/rate-limiter.js';
import { MINUTE } from '../../shared/time.js';
import { type InitData, validateInitData, type WebAppUser } from './telegram-init-data.js';

export interface AuthLocals {
  user: WebAppUser;
  actor: Actor;
}

export function currentAuth(res: Response): AuthLocals {
  return res.locals.auth as AuthLocals;
}

export function telegramAuth(botToken: string, maxAgeSec: number): RequestHandler {
  return (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const [scheme, ...rest] = header.split(' ');
    if (scheme?.toLowerCase() !== 'tma' || rest.length === 0) throw new UnauthorizedError('Missing Telegram init data');

    const initData: InitData = validateInitData(rest.join(' '), botToken, maxAgeSec);
    const { user } = initData;
    const name = [user.first_name, user.last_name].filter(Boolean).join(' ');
    res.locals.auth = {
      user,
      actor: { id: user.id, name: user.username ? `${name} (@${user.username})` : name },
    } satisfies AuthLocals;
    next();
  };
}

export function rateLimit(limit: number, windowMs = MINUTE, keyOf: (req: Request, res: Response) => string): RequestHandler {
  const limiter = new RateLimiter(limit, windowMs);
  return (req, res, next) => {
    if (!limiter.hit(keyOf(req, res))) throw new TooManyRequestsError('Слишком много запросов, подождите немного');
    next();
  };
}

export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' https://telegram.org",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "connect-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org",
    ].join('; '),
  });
  next();
};

const STATUS_BY_CODE: Record<string, number> = {
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  rate_limited: 429,
  generation_failed: 502,
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ZodError) {
      res.status(400).json({
        error: 'validation',
        message: 'Некорректные данные',
        issues: error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })),
      });
      return;
    }
    if (error instanceof DomainError) {
      res.status(STATUS_BY_CODE[error.code] ?? 400).json({ error: error.code, message: error.message });
      return;
    }
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: 'bad_json', message: 'Некорректный JSON' });
      return;
    }
    logger.error({ err: error, method: req.method, path: req.path }, 'Unhandled HTTP error');
    res.status(500).json({ error: 'internal', message: 'Внутренняя ошибка сервера' });
  };
}
