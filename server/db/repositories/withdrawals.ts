import { Long, ObjectId, type ClientSession } from 'mongodb';
import { getDatabase } from '../client.js';
import type { WithdrawalDocument } from '../collections/types.js';

export async function insertWithdrawal(withdrawal: Omit<WithdrawalDocument, '_id'>, session: ClientSession): Promise<WithdrawalDocument> {
  const document: WithdrawalDocument = { _id: new ObjectId(), ...withdrawal };
  await getDatabase().collection<WithdrawalDocument>('withdrawals').insertOne(document, { session });
  return document;
}

export async function listWithdrawals(limit: number): Promise<WithdrawalDocument[]> {
  return getDatabase().collection<WithdrawalDocument>('withdrawals').find().sort({ createdAt: -1 }).limit(limit).toArray();
}

export async function updateWithdrawalStatus(id: string, status: WithdrawalDocument['status'], session?: ClientSession): Promise<WithdrawalDocument | null> {
  if (!ObjectId.isValid(id)) return null;
  const result = await getDatabase().collection<WithdrawalDocument>('withdrawals').findOneAndUpdate(
    { _id: new ObjectId(id), status: 'requested' },
    { $set: { status, updatedAt: new Date() } },
    { returnDocument: 'after', session }
  );
  return result ?? null;
}

export async function withdrawalAmountToLong(amountSantim: number): Promise<Long> {
  return Long.fromNumber(amountSantim);
}
