import { Long, ObjectId } from 'mongodb';
import { withTransaction } from '../db/client.js';
import { insertWithdrawal, updateWithdrawalStatus } from '../db/repositories/withdrawals.js';
import { changeBalance, insertLedgerEntry } from '../db/repositories/wallets.js';
import { AppError } from '../lib/errors.js';
import type { WithdrawalDocument } from '../db/collections/types.js';

export async function requestWithdrawal(userId: ObjectId, amountSantim: number, destination: string): Promise<WithdrawalDocument> {
  if (!Number.isSafeInteger(amountSantim) || amountSantim < 1000) throw new AppError(400, 'Withdrawal minimum is 1,000 santim (10 ETB).');
  if (destination.trim().length < 5) throw new AppError(400, 'A valid mobile-money or bank destination is required.');
  return withTransaction(async (session) => {
    const now = new Date();
    const withdrawal = await insertWithdrawal({
      userId, amountSantim: Long.fromNumber(amountSantim), destination: destination.trim(),
      status: 'requested', createdAt: now, updatedAt: now
    }, session);
    const wallet = await changeBalance(userId, -amountSantim, session);
    await insertLedgerEntry({
      userId, walletId: wallet._id, kind: 'withdrawal', amountSantim: Long.fromNumber(-amountSantim),
      balanceAfterSantim: wallet.balanceSantim, reference: `withdrawal:${withdrawal._id.toHexString()}`,
      createdAt: now, metadata: { withdrawalId: withdrawal._id.toHexString() }
    }, session);
    return withdrawal;
  });
}

export async function setWithdrawalStatus(id: string, status: WithdrawalDocument['status']): Promise<WithdrawalDocument> {
  if (status === 'requested') throw new AppError(400, 'Withdrawal status transition is invalid.');
  return withTransaction(async (session) => {
    const updated = await updateWithdrawalStatus(id, status, session);
    if (!updated) throw new AppError(404, 'Requested withdrawal was not found or was already processed.');
    if (status === 'rejected') {
      const wallet = await changeBalance(updated.userId, updated.amountSantim.toNumber(), session);
      await insertLedgerEntry({
        userId: updated.userId, walletId: wallet._id, kind: 'adjustment',
        amountSantim: updated.amountSantim, balanceAfterSantim: wallet.balanceSantim,
        reference: `withdrawal-reversal:${updated._id.toHexString()}`, createdAt: new Date(),
        metadata: { withdrawalId: updated._id.toHexString() }
      }, session);
    }
    return updated;
  });
}
