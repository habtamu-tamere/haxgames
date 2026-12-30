import { Long, ObjectId, type ClientSession } from 'mongodb';
import { getDatabase } from '../client.js';
import type { ManualDepositDocument } from '../collections/types.js';

export async function createManualDeposit(
  userId: ObjectId,
  amountSantim: number,
  method: ManualDepositDocument['method'],
  expiresAt: Date
): Promise<ManualDepositDocument> {
  const now = new Date();
  const deposit: ManualDepositDocument = {
    _id: new ObjectId(),
    userId,
    amountSantim: Long.fromNumber(amountSantim),
    method,
    status: 'awaiting_receipt',
    expiresAt,
    createdAt: now,
    updatedAt: now
  };
  await getDatabase().collection<ManualDepositDocument>('deposits').insertOne(deposit);
  return deposit;
}

export async function findUserDeposits(userId: ObjectId, limit = 20): Promise<ManualDepositDocument[]> {
  await getDatabase().collection<ManualDepositDocument>('deposits').updateMany(
    { userId, status: 'awaiting_receipt', expiresAt: { $lte: new Date() } },
    { $set: { status: 'expired', updatedAt: new Date() } }
  );
  return getDatabase().collection<ManualDepositDocument>('deposits')
    .find({ userId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
}

export async function submitDepositReceipt(
  depositId: string,
  userId: ObjectId,
  receiptText: string,
  receiptUrl?: string
): Promise<ManualDepositDocument | null> {
  if (!ObjectId.isValid(depositId)) return null;
  const now = new Date();
  const deposits = getDatabase().collection<ManualDepositDocument>('deposits');
  const deposit = await deposits.findOneAndUpdate(
    { _id: new ObjectId(depositId), userId, status: 'awaiting_receipt', expiresAt: { $gt: now } },
    {
      $set: {
        status: 'pending_review',
        receiptText,
        ...(receiptUrl ? { receiptUrl } : {}),
        submittedAt: now,
        updatedAt: now
      }
    },
    { returnDocument: 'after' }
  );
  if (deposit) return deposit;
  await deposits.updateOne(
    { _id: new ObjectId(depositId), userId, status: 'awaiting_receipt', expiresAt: { $lte: now } },
    { $set: { status: 'expired', updatedAt: now } }
  );
  return null;
}

export async function listAdminDeposits(limit = 100): Promise<ManualDepositDocument[]> {
  return getDatabase().collection<ManualDepositDocument>('deposits')
    .find({ status: { $in: ['pending_review', 'approved', 'rejected', 'expired'] } })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
}

export async function findDepositForReview(depositId: string, session: ClientSession): Promise<ManualDepositDocument | null> {
  if (!ObjectId.isValid(depositId)) return null;
  return getDatabase().collection<ManualDepositDocument>('deposits')
    .findOne({ _id: new ObjectId(depositId), status: 'pending_review' }, { session });
}

export async function finishDepositReview(
  depositId: ObjectId,
  reviewerTelegramId: string,
  status: 'approved' | 'rejected',
  reviewNote: string | undefined,
  session: ClientSession
): Promise<boolean> {
  const now = new Date();
  const result = await getDatabase().collection<ManualDepositDocument>('deposits').updateOne(
    { _id: depositId, status: 'pending_review' },
    {
      $set: {
        status,
        reviewedAt: now,
        reviewedBy: reviewerTelegramId,
        updatedAt: now,
        ...(reviewNote ? { reviewNote } : {})
      }
    },
    { session }
  );
  return result.modifiedCount === 1;
}
