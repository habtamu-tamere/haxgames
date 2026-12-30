import { Long } from 'mongodb';
import { withTransaction } from '../db/client.js';
import { changeBalance, insertLedgerEntry } from '../db/repositories/wallets.js';
import {
  createManualDeposit,
  findDepositForReview,
  findUserDeposits,
  finishDepositReview,
  listAdminDeposits,
  submitDepositReceipt
} from '../db/repositories/deposits.js';
import type { ManualDepositDocument } from '../db/collections/types.js';
import { AppError } from '../lib/errors.js';
import type { UserDocument } from '../db/collections/types.js';

export const MINIMUM_MANUAL_DEPOSIT_SANTIM = 5000;
export const DEPOSIT_RECEIPT_WINDOW_MS = 10 * 60 * 1000;

export function validateManualDepositAmount(amountSantim: number): void {
  if (!Number.isSafeInteger(amountSantim) || amountSantim < MINIMUM_MANUAL_DEPOSIT_SANTIM || amountSantim > 10000000) {
    throw new AppError(400, 'Deposits must be between 50 ETB and 100,000 ETB.', 'INVALID_DEPOSIT_AMOUNT');
  }
}

export async function beginManualDeposit(
  user: UserDocument,
  amountSantim: number,
  method: ManualDepositDocument['method']
): Promise<ManualDepositDocument> {
  validateManualDepositAmount(amountSantim);
  return createManualDeposit(user._id, amountSantim, method, new Date(Date.now() + DEPOSIT_RECEIPT_WINDOW_MS));
}

export async function submitManualDepositReceipt(
  depositId: string,
  userId: UserDocument['_id'],
  receiptText: string,
  receiptUrl?: string
): Promise<ManualDepositDocument> {
  const deposit = await submitDepositReceipt(depositId, userId, receiptText.trim(), receiptUrl?.trim());
  if (!deposit) throw new AppError(409, 'This request has expired or is no longer accepting a receipt.', 'DEPOSIT_REQUEST_CLOSED');
  return deposit;
}

export async function reviewManualDeposit(
  depositId: string,
  reviewerTelegramId: string,
  decision: 'approved' | 'rejected',
  reviewNote?: string
): Promise<ManualDepositDocument> {
  return withTransaction(async (session) => {
    const deposit = await findDepositForReview(depositId, session);
    if (!deposit) throw new AppError(404, 'Deposit receipt was not found or has already been reviewed.', 'DEPOSIT_NOT_REVIEWABLE');
    const changed = await finishDepositReview(deposit._id, reviewerTelegramId, decision, reviewNote, session);
    if (!changed) throw new AppError(409, 'Deposit was reviewed by another admin.', 'DEPOSIT_REVIEW_CONFLICT');

    if (decision === 'approved') {
      const amountSantim = deposit.amountSantim.toNumber();
      const wallet = await changeBalance(deposit.userId, amountSantim, session);
      await insertLedgerEntry({
        userId: deposit.userId,
        walletId: wallet._id,
        kind: 'deposit',
        amountSantim: Long.fromNumber(amountSantim),
        balanceAfterSantim: wallet.balanceSantim,
        reference: `manual-deposit:${deposit._id.toHexString()}`,
        createdAt: new Date(),
        metadata: {
          depositId: deposit._id.toHexString(),
          method: deposit.method,
          reviewerTelegramId
        }
      }, session);
    }
    return { ...deposit, status: decision, reviewedAt: new Date(), reviewedBy: reviewerTelegramId, ...(reviewNote ? { reviewNote } : {}) };
  });
}

export { findUserDeposits, listAdminDeposits };
