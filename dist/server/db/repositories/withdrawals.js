import { Long, ObjectId } from 'mongodb';
import { getDatabase } from '../client.js';
export async function insertWithdrawal(withdrawal, session) {
    const document = { _id: new ObjectId(), ...withdrawal };
    await getDatabase().collection('withdrawals').insertOne(document, { session });
    return document;
}
export async function listWithdrawals(limit) {
    return getDatabase().collection('withdrawals').find().sort({ createdAt: -1 }).limit(limit).toArray();
}
export async function updateWithdrawalStatus(id, status, session) {
    if (!ObjectId.isValid(id))
        return null;
    const result = await getDatabase().collection('withdrawals').findOneAndUpdate({ _id: new ObjectId(id), status: 'requested' }, { $set: { status, updatedAt: new Date() } }, { returnDocument: 'after', session });
    return result ?? null;
}
export async function withdrawalAmountToLong(amountSantim) {
    return Long.fromNumber(amountSantim);
}
