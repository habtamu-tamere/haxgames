import { Long, ObjectId } from 'mongodb';
import { getDatabase } from '../client.js';
export async function createPayment(userId, txRef, amountSantim) {
    const now = new Date();
    const payment = {
        _id: new ObjectId(), userId, txRef, amountSantim: Long.fromNumber(amountSantim),
        status: 'pending', createdAt: now, updatedAt: now
    };
    await getDatabase().collection('payments').insertOne(payment);
    return payment;
}
export async function saveCheckoutUrl(txRef, checkoutUrl) {
    await getDatabase().collection('payments').updateOne({ txRef, status: 'pending' }, { $set: { checkoutUrl, updatedAt: new Date() } });
}
export async function markPaymentFailed(txRef) {
    await getDatabase().collection('payments').updateOne({ txRef, status: 'pending' }, { $set: { status: 'failed', updatedAt: new Date() } });
}
export async function findPayment(txRef) {
    return getDatabase().collection('payments').findOne({ txRef });
}
export async function markPaymentSucceeded(txRef, providerRef, session) {
    const result = await getDatabase().collection('payments').findOneAndUpdate({ txRef, status: 'pending' }, { $set: { status: 'succeeded', providerRef, updatedAt: new Date() } }, { returnDocument: 'after', session });
    return result ?? null;
}
