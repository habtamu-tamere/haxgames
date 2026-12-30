import { Long, ObjectId } from 'mongodb';
import { getDatabase } from '../client.js';
export async function createManualDeposit(userId, amountSantim, method, expiresAt) {
    const now = new Date();
    const deposit = {
        _id: new ObjectId(),
        userId,
        amountSantim: Long.fromNumber(amountSantim),
        method,
        status: 'awaiting_receipt',
        expiresAt,
        createdAt: now,
        updatedAt: now
    };
    await getDatabase().collection('deposits').insertOne(deposit);
    return deposit;
}
export async function findUserDeposits(userId, limit = 20) {
    await getDatabase().collection('deposits').updateMany({ userId, status: 'awaiting_receipt', expiresAt: { $lte: new Date() } }, { $set: { status: 'expired', updatedAt: new Date() } });
    return getDatabase().collection('deposits')
        .find({ userId })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
}
export async function submitDepositReceipt(depositId, userId, receiptText, receiptUrl) {
    if (!ObjectId.isValid(depositId))
        return null;
    const now = new Date();
    const deposits = getDatabase().collection('deposits');
    const deposit = await deposits.findOneAndUpdate({ _id: new ObjectId(depositId), userId, status: 'awaiting_receipt', expiresAt: { $gt: now } }, {
        $set: {
            status: 'pending_review',
            receiptText,
            ...(receiptUrl ? { receiptUrl } : {}),
            submittedAt: now,
            updatedAt: now
        }
    }, { returnDocument: 'after' });
    if (deposit)
        return deposit;
    await deposits.updateOne({ _id: new ObjectId(depositId), userId, status: 'awaiting_receipt', expiresAt: { $lte: now } }, { $set: { status: 'expired', updatedAt: now } });
    return null;
}
export async function listAdminDeposits(limit = 100) {
    return getDatabase().collection('deposits')
        .find({ status: { $in: ['pending_review', 'approved', 'rejected', 'expired'] } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
}
export async function findDepositForReview(depositId, session) {
    if (!ObjectId.isValid(depositId))
        return null;
    return getDatabase().collection('deposits')
        .findOne({ _id: new ObjectId(depositId), status: 'pending_review' }, { session });
}
export async function finishDepositReview(depositId, reviewerTelegramId, status, reviewNote, session) {
    const now = new Date();
    const result = await getDatabase().collection('deposits').updateOne({ _id: depositId, status: 'pending_review' }, {
        $set: {
            status,
            reviewedAt: now,
            reviewedBy: reviewerTelegramId,
            updatedAt: now,
            ...(reviewNote ? { reviewNote } : {})
        }
    }, { session });
    return result.modifiedCount === 1;
}
