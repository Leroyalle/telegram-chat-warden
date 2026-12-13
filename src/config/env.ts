import { z } from 'zod';

const csv = z
  .string()
  .default('')
  .transform(value =>
    value
      .split(',')
      .map(item => item.trim())
      .filter(Boolean),
  );

const booleanFlag = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform(value => value === 'true' || value === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  BOT_TOKEN: z.string().min(1, 'BOT_TOKEN is required'),
  ADMIN_IDS: csv.pipe(z.array(z.coerce.number().int())),

  AI_API_KEY: z.string().min(1, 'AI_API_KEY is required'),
  AI_MODEL: z.string().min(1).default('xiaomi/mimo-v2-flash:free'),
  AI_FALLBACK_MODELS: csv,
  /** Model with image input for /rate on pictures; pictures are ignored when empty. */
  AI_VISION_MODEL: z.string().min(1).optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),

  PORT: z.coerce.number().int().positive().default(3000),
  TRUST_PROXY: booleanFlag,
  DATABASE_PATH: z.string().min(1).default('./data/warden.db'),

  WEBAPP_URL: z.string().url().optional(),
  WEBAPP_SHORT_NAME: z
    .string()
    .regex(/^[A-Za-z0-9_]{3,30}$/)
    .optional(),
  INIT_DATA_MAX_AGE_SEC: z.coerce.number().int().positive().default(86_400),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const normalized = {
    ...source,
    // Back-compat with the original variable name.
    BOT_TOKEN: source.BOT_TOKEN ?? source.BOT_API_TOKEN,
    WEBAPP_URL: source.WEBAPP_URL || undefined,
    AI_VISION_MODEL: source.AI_VISION_MODEL || undefined,
    WEBAPP_SHORT_NAME: source.WEBAPP_SHORT_NAME || undefined,
  };

  const parsed = envSchema.safeParse(normalized);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(issue => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${issues.join('\n')}`);
  }
  return parsed.data;
}
