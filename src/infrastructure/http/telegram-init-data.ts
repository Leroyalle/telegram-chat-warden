import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { UnauthorizedError } from '../../shared/errors.js';

const webAppUserSchema = z.object({
  id: z.number().int(),
  first_name: z.string(),
  last_name: z.string().optional(),
  username: z.string().optional(),
  language_code: z.string().optional(),
  photo_url: z.string().optional(),
  is_bot: z.boolean().optional(),
});

export type WebAppUser = z.infer<typeof webAppUserSchema>;

export interface InitData {
  user: WebAppUser;
  authDate: number;
  startParam: string | null;
}

/**
 * Verifies Telegram Mini App init data as described in
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateInitData(raw: string, botToken: string, maxAgeSec: number, now = Date.now()): InitData {
  const params = new URLSearchParams(raw);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) throw new UnauthorizedError('Missing init data signature');
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(dataCheckString).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) throw new UnauthorizedError('Invalid init data signature');

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0) throw new UnauthorizedError('Missing auth_date');
  const ageSec = now / 1000 - authDate;
  if (ageSec > maxAgeSec) throw new UnauthorizedError('Init data expired, reopen the app');
  if (ageSec < -60) throw new UnauthorizedError('Init data is from the future');

  let user: WebAppUser;
  try {
    user = webAppUserSchema.parse(JSON.parse(params.get('user') ?? ''));
  } catch {
    throw new UnauthorizedError('Init data has no valid user');
  }
  if (user.is_bot) throw new UnauthorizedError('Bots cannot use the panel');

  return { user, authDate, startParam: params.get('start_param') };
}

/** Builds signed init data; used by tests and local development tooling. */
export function signInitData(fields: Record<string, string>, botToken: string): string {
  const dataCheckString = Object.entries(fields)
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}
