import { Long } from 'mongodb';
import { withTransaction } from '../db/client.js';
import { insertLedgerEntry, changeBalance, getSpentToday } from '../db/repositories/wallets.js';
import { AppError } from '../lib/errors.js';
export async function creditWallet(userId, amountSantim, reference, kind) {
    if (!Number.isSafeInteger(amountSantim) || amountSantim <= 0)
        throw new AppError(400, 'Amount must be a positive whole number of santim.');
    await withTransaction(async (session) => {
        const wallet = await changeBalance(userId, amountSantim, session);
        await insertLedgerEntry({
            userId, walletId: wallet._id, kind, amountSantim: Long.fromNumber(amountSantim),
            balanceAfterSantim: wallet.balanceSantim, reference, createdAt: new Date(), metadata: {}
        }, session);
    });
}
export async function debitWallet(user, amountSantim, reference, kind) {
    if (!Number.isSafeInteger(amountSantim) || amountSantim <= 0)
        throw new AppError(400, 'Amount must be a positive whole number of santim.');
    if (kind === 'ticket_purchase') {
        const spent = await getSpentToday(user._id);
        const limit = user.dailyLimitSantim.toNumber();
        if (spent + amountSantim > limit)
            throw new AppError(409, 'This purchase would exceed your daily responsible gaming limit.', 'DAILY_LIMIT_EXCEEDED');
    }
    await withTransaction(async (session) => {
        const wallet = await changeBalance(user._id, -amountSantim, session);
        await insertLedgerEntry({
            userId: user._id, walletId: wallet._id, kind, amountSantim: Long.fromNumber(-amountSantim),
            balanceAfterSantim: wallet.balanceSantim, reference, createdAt: new Date(), metadata: {}
        }, session);
    });
}
