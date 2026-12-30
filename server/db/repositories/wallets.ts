import { Long, ObjectId, type ClientSession } from 'mongodb';
import { getDatabase } from '../client.js';
import type { LedgerEntryDocument, UserDocument, WalletDocument } from '../collections/types.js';
import { setDailyLimit as updateDailyLimit } from './users.js';
import { AppError } from '../../lib/errors.js';

export async function getWallet(userId: ObjectId): Promise<WalletDocument | null> {
  return getDatabase().collection<WalletDocument>('wallets').findOne({ userId });
}

export async function setDailyLimit(userId: ObjectId, limitSantim: number): Promise<boolean> {
  return updateDailyLimit(userId, limitSantim);
}

export async function changeBalance(userId: ObjectId, amountSantim: number, session: ClientSession): Promise<WalletDocument> {
  const balanceConstraint = amountSantim < 0
    ? { $gte: Long.fromNumber(-amountSantim) }
    : { $lte: Long.fromNumber(Number.MAX_SAFE_INTEGER - amountSantim) };
  const wallet = await getDatabase().collection<WalletDocument>('wallets').findOneAndUpdate(
    { userId, balanceSantim: balanceConstraint },
    { $inc: { balanceSantim: Long.fromNumber(amountSantim) }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after', session }
  );
  if (!wallet) throw new AppError(409, amountSantim < 0 ? 'Insufficient wallet funds.' : 'Wallet balance would exceed the supported limit.', 'WALLET_BALANCE_LIMIT');
  return wallet;
}

export async function insertLedgerEntry(entry: Omit<LedgerEntryDocument, '_id'>, session: ClientSession): Promise<LedgerEntryDocument> {
  const doc: LedgerEntryDocument = { _id: new ObjectId(), ...entry };
  await getDatabase().collection<LedgerEntryDocument>('ledger_entries').insertOne(doc, { session });
  return doc;
}

export async function listLedger(userId: ObjectId, limit: number): Promise<LedgerEntryDocument[]> {
  return getDatabase().collection<LedgerEntryDocument>('ledger_entries').find({ userId }).sort({ createdAt: -1 }).limit(limit).toArray();
}

export async function consumeDailyLimit(userId: ObjectId, limitSantim: Long, amountSantim: number, session: ClientSession): Promise<boolean> {
  const today = new Date().toISOString().slice(0, 10);
  const amount = Long.fromNumber(amountSantim);
  const result = await getDatabase().collection<UserDocument>('users').updateOne(
    {
      _id: userId,
      $expr: {
        $lte: [
          { $add: [{ $cond: [{ $eq: ['$dailySpendDate', today] }, { $ifNull: ['$dailySpentSantim', Long.ZERO] }, Long.ZERO] }, amount] },
          limitSantim
        ]
      }
    },
    [{
      $set: {
        dailySpendDate: today,
        dailySpentSantim: {
          $add: [{ $cond: [{ $eq: ['$dailySpendDate', today] }, { $ifNull: ['$dailySpentSantim', Long.ZERO] }, Long.ZERO] }, amount]
        }
      }
    }],
    { session }
  );
  return result.modifiedCount === 1;
}
