import { z } from 'zod';
import { ConfigurationError } from './errors.js';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  MONGODB_URI: z.string().optional(),
  MONGODB_DB_NAME: z.string().default('lottery_app'),
  REDIS_URL: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_MINI_APP_URL: z.string().url().optional(),
  TELEGRAM_WEBHOOK_URL: z.string().url().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  TELEGRAM_INIT_DATA_MAX_AGE_SECONDS: z.coerce.number().positive().default(86400),
  CHAPA_SECRET_KEY: z.string().optional(),
  CHAPA_WEBHOOK_SECRET: z.string().optional(),
  CHAPA_WEBHOOK_URL: z.string().url().optional(),
  CHAPA_RETURN_URL: z.string().url().optional(),
  TELEBIRR_DEPOSIT_NUMBER: z.string().default('0941016936'),
  CBE_DEPOSIT_ACCOUNT: z.string().default('1000332273648'),
  APP_BASE_URL: z.string().url().default('http://localhost:3001'),
  ADMIN_TELEGRAM_IDS: z.string().default(''),
  RESPONSIBLE_GAMING_DEFAULT_DAILY_LIMIT_SANTIM: z.coerce.number().int().positive().default(100000)
});

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new ConfigurationError(`Invalid configuration: ${parsed.error.issues.map((issue) => issue.path.join('.') + ' ' + issue.message).join('; ')}`);
  }
  return parsed.data;
}

export const config = loadConfig();
export const adminTelegramIds = new Set(config.ADMIN_TELEGRAM_IDS.split(',').map((id) => id.trim()).filter(Boolean));
