import { Long, ObjectId } from 'mongodb';
import { getDatabase } from '../client.js';
import type { PaymentDocument } from '../collections/types.js';

export async function createPayment(userId: ObjectId, txRef: string, amountSantim: number): Promise<PaymentDocument> {
  const now = new Date();
  const payment: PaymentDocument = {
    _id: new ObjectId(), userId, txRef, amountSantim: Long.fromNumber(amountSantim),
    status: 'pending', createdAt: now, updatedAt: now
  };
  await getDatabase().collection<PaymentDocument>('payments').insertOne(payment);
  return payment;
}

export async function saveCheckoutUrl(txRef: string, checkoutUrl: string): Promise<void> {
  await getDatabase().collection<PaymentDocument>('payments').updateOne(
    { txRef, status: 'pending' },
    { $set: { checkoutUrl, updatedAt: new Date() } }
  );
}

export async function markPaymentFailed(txRef: string): Promise<void> {
  await getDatabase().collection<PaymentDocument>('payments').updateOne(
    { txRef, status: 'pending' },
    { $set: { status: 'failed', updatedAt: new Date() } }
  );
}

export async function findPayment(txRef: string): Promise<PaymentDocument | null> {
  return getDatabase().collection<PaymentDocument>('payments').findOne({ txRef });
}

export async function markPaymentSucceeded(txRef: string, providerRef: string, session: import('mongodb').ClientSession): Promise<PaymentDocument | null> {
  const result = await getDatabase().collection<PaymentDocument>('payments').findOneAndUpdate(
    { txRef, status: 'pending' },
    { $set: { status: 'succeeded', providerRef, updatedAt: new Date() } },
    { returnDocument: 'after', session }
  );
  return result ?? null;
}
