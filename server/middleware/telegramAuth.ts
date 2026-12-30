import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';
import { config } from '../lib/env.js';
import { upsertTelegramUser, type TelegramProfile } from '../db/repositories/users.js';
import type { UserDocument } from '../db/collections/types.js';
import { adminTelegramIds } from '../lib/env.js';

declare global {
  namespace Express {
    interface Request {
      telegramUser?: TelegramProfile;
      account?: UserDocument;
    }
  }
}

function isValidTelegramInitData(initData: string, botToken: string, maxAgeSeconds: number): TelegramProfile | null {
  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  const authDate = Number(params.get('auth_date'));
  if (!receivedHash || !Number.isInteger(authDate)) return null;
  const age = Math.floor(Date.now() / 1000) - authDate;
  if (age < -30 || age > maxAgeSeconds) return null;

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expectedHash = createHmac('sha256', secretKey).update(dataCheckString).digest();
  const providedHash = Buffer.from(receivedHash, 'hex');
  if (providedHash.length !== expectedHash.length || !timingSafeEqual(providedHash, expectedHash)) return null;

  const rawUser = params.get('user');
  if (!rawUser) return null;
  try {
    const user = JSON.parse(rawUser) as TelegramProfile;
    if (!user || typeof user.id !== 'number' || !Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.first_name !== 'string') return null;
    return { ...user, id: String(user.id) };
  } catch {
    return null;
  }
}

export async function requireTelegramUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = config.TELEGRAM_BOT_TOKEN;
  const initData = req.header('x-telegram-init-data');
  if (!token || !initData) {
    next(new AppError(401, 'Valid Telegram Mini App authentication is required.', 'UNAUTHENTICATED'));
    return;
  }
  const profile = isValidTelegramInitData(initData, token, config.TELEGRAM_INIT_DATA_MAX_AGE_SECONDS);
  if (!profile) {
    next(new AppError(401, 'Telegram authentication data is invalid or expired.', 'UNAUTHENTICATED'));
    return;
  }
  try {
    req.account = await upsertTelegramUser(profile, config.RESPONSIBLE_GAMING_DEFAULT_DAILY_LIMIT_SANTIM);
    req.telegramUser = profile;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.telegramUser || !adminTelegramIds.has(req.telegramUser.id)) {
    next(new AppError(403, 'Administrator access is required.', 'FORBIDDEN'));
    return;
  }
  next();
}

export { isValidTelegramInitData };
