import { Long, ObjectId, type ClientSession } from 'mongodb';
import { getDatabase } from '../client.js';
import type { UserDocument, WalletDocument } from '../collections/types.js';

export interface TelegramProfile {
  id: string;
  first_name: string;
  last_name?: string;
  username?: string;
}

export async function upsertTelegramUser(profile: TelegramProfile, defaultLimitSantim: number, session?: ClientSession): Promise<UserDocument> {
  const db = getDatabase();
  const now = new Date();
  await db.collection<UserDocument>('users').updateOne(
    { telegramId: profile.id },
    {
      $set: { firstName: profile.first_name, ...(profile.last_name ? { lastName: profile.last_name } : {}), ...(profile.username ? { username: profile.username } : {}) },
      $setOnInsert: {
        createdAt: now, dailyLimitSantim: Long.fromNumber(defaultLimitSantim), limitResetAt: now,
        dailySpendDate: now.toISOString().slice(0, 10), dailySpentSantim: Long.ZERO
      }
    },
    { upsert: true, session }
  );
  const user = await db.collection<UserDocument>('users').findOne({ telegramId: profile.id }, { session });
  if (!user) throw new Error('Failed to retrieve user after upsert.');
  await db.collection<WalletDocument>('wallets').updateOne(
    { userId: user._id },
    { $setOnInsert: { balanceSantim: Long.ZERO, updatedAt: now } },
    { upsert: true, session }
  );
  return user;
}

export async function findUserById(id: string): Promise<UserDocument | null> {
  if (!ObjectId.isValid(id)) return null;
  return getDatabase().collection<UserDocument>('users').findOne({ _id: new ObjectId(id) });
}

export async function setDailyLimit(userId: ObjectId, limitSantim: number): Promise<boolean> {
  const result = await getDatabase().collection<UserDocument>('users').updateOne(
    { _id: userId, dailyLimitSantim: { $gte: Long.fromNumber(limitSantim) } },
    { $set: { dailyLimitSantim: Long.fromNumber(limitSantim) } }
  );
  return result.matchedCount === 1;
}
