import { randomUUID } from 'node:crypto';
import { Long, ObjectId } from 'mongodb';
import { withTransaction } from '../db/client.js';
import { createPayment, findPayment, markPaymentFailed, markPaymentSucceeded, saveCheckoutUrl } from '../db/repositories/payments.js';
import { changeBalance, insertLedgerEntry } from '../db/repositories/wallets.js';
import { AppError } from '../lib/errors.js';
import { config } from '../lib/env.js';
import type { UserDocument } from '../db/collections/types.js';

interface ChapaInitializeResponse {
  status: string;
  message: string;
  data?: { checkout_url: string };
}

interface ChapaVerifyResponse {
  status: string;
  message: string;
  data?: { status: string; currency: string; amount: string; tx_ref: string; reference?: string };
}

function santimToEtb(amountSantim: number): string {
  return `${Math.floor(amountSantim / 100)}.${String(amountSantim % 100).padStart(2, '0')}`;
}

function etbToSantim(amount: string): number | null {
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(amount);
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0'));
  const total = whole * 100 + fraction;
  return Number.isSafeInteger(total) ? total : null;
}

export async function initializeDeposit(user: UserDocument, amountSantim: number, firstName: string, lastName: string, email: string): Promise<{ txRef: string; checkoutUrl: string }> {
  if (!config.CHAPA_SECRET_KEY) throw new AppError(503, 'Chapa deposits are not configured.', 'INTEGRATION_DISABLED');
  if (!Number.isSafeInteger(amountSantim) || amountSantim < 1000) throw new AppError(400, 'Deposit minimum is 1,000 santim (10 ETB).');
  const txRef = `lottery-${randomUUID()}`;
  await createPayment(user._id, txRef, amountSantim);
  try {
    const response = await fetch('https://api.chapa.co/v1/transaction/initialize', {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${config.CHAPA_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: santimToEtb(amountSantim), currency: 'ETB', email, first_name: firstName,
        last_name: lastName || firstName, tx_ref: txRef,
        callback_url: `${config.APP_BASE_URL}/api/payments/chapa/callback`,
        ...(config.CHAPA_RETURN_URL ? { return_url: config.CHAPA_RETURN_URL } : {}),
        customization: { title: 'Wallet deposit', description: 'Add funds to your game wallet' }
      })
    });
    if (!response.ok) throw new AppError(502, `Chapa initialization failed with HTTP ${response.status}.`, 'PAYMENT_PROVIDER_ERROR');
    const result = await response.json() as ChapaInitializeResponse;
    if (result.status !== 'success' || !result.data?.checkout_url) {
      throw new AppError(502, result.message || 'Chapa did not return a checkout URL.', 'PAYMENT_PROVIDER_ERROR');
    }
    await saveCheckoutUrl(txRef, result.data.checkout_url);
    return { txRef, checkoutUrl: result.data.checkout_url };
  } catch (error) {
    await markPaymentFailed(txRef);
    throw error;
  }
}

export async function verifyDeposit(txRef: string, expectedUserId?: ObjectId): Promise<void> {
  if (!config.CHAPA_SECRET_KEY) throw new AppError(503, 'Chapa payment verification is not configured.', 'INTEGRATION_DISABLED');
  const payment = await findPayment(txRef);
  if (!payment || (expectedUserId && !payment.userId.equals(expectedUserId))) throw new AppError(404, 'Payment was not found.', 'PAYMENT_NOT_FOUND');
  if (payment.status === 'succeeded') return;

  const response = await fetch(`https://api.chapa.co/v1/transaction/verify/${encodeURIComponent(txRef)}`, {
    headers: { Authorization: `Bearer ${config.CHAPA_SECRET_KEY}` },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new AppError(502, `Chapa verification failed with HTTP ${response.status}.`, 'PAYMENT_PROVIDER_ERROR');
  const result = await response.json() as ChapaVerifyResponse;
  const data = result.data;
  if (result.status !== 'success' || !data || data.status !== 'success' || data.tx_ref !== txRef || data.currency !== 'ETB' || etbToSantim(data.amount) !== payment.amountSantim.toNumber()) {
    throw new AppError(409, 'Provider verification does not match the recorded payment.', 'PAYMENT_VERIFICATION_MISMATCH');
  }

  await withTransaction(async (session) => {
    const changed = await markPaymentSucceeded(txRef, data.reference ?? txRef, session);
    if (!changed) return;
    const wallet = await changeBalance(changed.userId, changed.amountSantim.toNumber(), session);
    await insertLedgerEntry({
      userId: changed.userId, walletId: wallet._id, kind: 'deposit', amountSantim: Long.fromNumber(changed.amountSantim.toNumber()),
      balanceAfterSantim: wallet.balanceSantim, reference: `deposit:${txRef}`, createdAt: new Date(), metadata: { provider: 'chapa', providerRef: data.reference ?? txRef }
    }, session);
  });
}
