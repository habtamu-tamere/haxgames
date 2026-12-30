import { createHmac, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { getDatabase } from './db/client.js';
import { listLedger, getWallet, setDailyLimit } from './db/repositories/wallets.js';
import { findUserTickets, findUserCards, listRecentDraws } from './db/repositories/games.js';
import { listWithdrawals } from './db/repositories/withdrawals.js';
import { getAvailableRounds, buyGameEntry, scheduleRound } from './services/gameService.js';
import { initializeDeposit, verifyDeposit } from './services/chapaService.js';
import { requestWithdrawal, setWithdrawalStatus } from './services/withdrawalService.js';
import { beginManualDeposit, findUserDeposits, listAdminDeposits, reviewManualDeposit, submitManualDepositReceipt } from './services/manualDepositService.js';
import { requireAdmin, requireTelegramUser } from './middleware/telegramAuth.js';
import { adminTelegramIds, config } from './lib/env.js';
import { AppError } from './lib/errors.js';
const app = express();
app.disable('x-powered-by');
let telegramWebhookHandler;
export function setTelegramWebhookHandler(handler) {
    telegramWebhookHandler = handler;
}
app.use(express.json({
    limit: '32kb',
    verify: (req, _res, buffer) => {
        if (req.originalUrl.startsWith('/api/payments/chapa/webhook')) {
            req.rawBody = Buffer.from(buffer);
        }
    }
}));
const depositSchema = z.object({
    amountSantim: z.number().int().safe().min(1000).max(10000000),
    email: z.string().email().max(254)
});
function routeId(value) {
    if (typeof value !== 'string' || !value)
        throw new AppError(400, 'Invalid route identifier.');
    return value;
}
const roundSchema = z.object({
    game: z.enum(['lottery', 'bingo', 'keno']),
    ticketPriceSantim: z.number().int().safe().positive().max(10000000),
    opensAt: z.string().datetime(),
    closesAt: z.string().datetime(),
    drawAt: z.string().datetime()
});
app.get('/healthz', async (_req, res, next) => {
    try {
        await getDatabase().command({ ping: 1 });
        res.json({ ok: true, database: 'connected' });
    }
    catch (error) {
        next(error);
    }
});
app.get('/api/me', requireTelegramUser, (req, res) => {
    const user = req.account;
    res.json({
        id: user._id.toHexString(), telegramId: user.telegramId, firstName: user.firstName,
        lastName: user.lastName ?? null, username: user.username ?? null,
        dailyLimitSantim: user.dailyLimitSantim.toString(), isAdmin: adminTelegramIds.has(user.telegramId)
    });
});
app.get('/api/wallet', requireTelegramUser, async (req, res, next) => {
    try {
        const wallet = await getWallet(req.account._id);
        if (!wallet)
            throw new AppError(404, 'Wallet not found.');
        const ledger = await listLedger(req.account._id, 50);
        res.json({ balanceSantim: wallet.balanceSantim.toString(), transactions: ledger.map((entry) => ({
                id: entry._id.toHexString(), kind: entry.kind, amountSantim: entry.amountSantim.toString(),
                balanceAfterSantim: entry.balanceAfterSantim.toString(), reference: entry.reference, createdAt: entry.createdAt.toISOString()
            })) });
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/deposits', requireTelegramUser, async (req, res, next) => {
    try {
        const body = z.object({
            amountSantim: z.number().int().safe().min(5000).max(10000000),
            method: z.enum(['telebirr', 'cbe'])
        }).parse(req.body);
        const deposit = await beginManualDeposit(req.account, body.amountSantim, body.method);
        res.status(201).json({
            id: deposit._id.toHexString(),
            amountSantim: deposit.amountSantim.toString(),
            method: deposit.method,
            status: deposit.status,
            expiresAt: deposit.expiresAt.toISOString(),
            destination: deposit.method === 'telebirr' ? config.TELEBIRR_DEPOSIT_NUMBER : config.CBE_DEPOSIT_ACCOUNT
        });
    }
    catch (error) {
        next(error);
    }
});
app.get('/api/deposits', requireTelegramUser, async (req, res, next) => {
    try {
        const deposits = await findUserDeposits(req.account._id);
        res.json(deposits.map((deposit) => ({
            id: deposit._id.toHexString(),
            amountSantim: deposit.amountSantim.toString(),
            method: deposit.method,
            status: deposit.status,
            expiresAt: deposit.expiresAt.toISOString(),
            destination: deposit.method === 'telebirr' ? config.TELEBIRR_DEPOSIT_NUMBER : config.CBE_DEPOSIT_ACCOUNT,
            createdAt: deposit.createdAt.toISOString(),
            submittedAt: deposit.submittedAt?.toISOString() ?? null
        })));
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/deposits/:id/receipt', requireTelegramUser, async (req, res, next) => {
    try {
        const body = z.object({
            receiptText: z.string().trim().min(8).max(4000),
            receiptUrl: z.string().trim().url().max(2048).refine((value) => value.startsWith('https://'), 'Receipt link must use HTTPS.').optional()
        }).parse(req.body);
        const deposit = await submitManualDepositReceipt(routeId(req.params.id), req.account._id, body.receiptText, body.receiptUrl);
        res.json({ id: deposit._id.toHexString(), status: deposit.status, submittedAt: deposit.submittedAt?.toISOString() });
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/payments/chapa/initialize', requireTelegramUser, async (req, res, next) => {
    try {
        const body = depositSchema.parse(req.body);
        const profile = req.telegramUser;
        const result = await initializeDeposit(req.account, body.amountSantim, profile.first_name, profile.last_name ?? '', body.email);
        res.status(201).json(result);
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/payments/chapa/:txRef/verify', requireTelegramUser, async (req, res, next) => {
    try {
        await verifyDeposit(routeId(req.params.txRef), req.account._id);
        res.json({ verified: true });
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/payments/chapa/webhook', async (req, res, next) => {
    try {
        const secret = config.CHAPA_WEBHOOK_SECRET;
        if (!secret || !req.rawBody)
            throw new AppError(503, 'Chapa webhook is not configured.', 'INTEGRATION_DISABLED');
        const signature = req.header('x-chapa-signature');
        if (!signature)
            throw new AppError(401, 'Missing Chapa webhook signature.', 'INVALID_SIGNATURE');
        const expected = createHmac('sha256', secret).update(req.rawBody).digest();
        const received = Buffer.from(signature, 'hex');
        if (received.length !== expected.length || !timingSafeEqual(received, expected))
            throw new AppError(401, 'Invalid Chapa webhook signature.', 'INVALID_SIGNATURE');
        const event = JSON.parse(req.rawBody.toString('utf8'));
        if (typeof event.tx_ref === 'string' && event.status === 'success')
            await verifyDeposit(event.tx_ref);
        res.sendStatus(200);
    }
    catch (error) {
        next(error);
    }
});
app.get('/api/payments/chapa/callback', async (req, res, next) => {
    try {
        const body = z.object({
            trx_ref: z.string().optional(),
            tx_ref: z.string().optional()
        }).parse(req.body ?? {});
        const txRef = z.string().min(1).parse(body.trx_ref ?? body.tx_ref ?? req.query.trx_ref ?? req.query.tx_ref);
        await verifyDeposit(txRef);
        res.redirect(303, config.CHAPA_RETURN_URL ?? config.APP_BASE_URL);
    }
    catch (error) {
        next(error);
    }
});
app.get('/api/games/rounds', requireTelegramUser, async (_req, res, next) => {
    try {
        const rounds = await getAvailableRounds();
        res.json(rounds.map((round) => ({
            id: round._id.toHexString(), game: round.game, state: round.state,
            ticketPriceSantim: round.ticketPriceSantim.toString(), opensAt: round.opensAt.toISOString(),
            closesAt: round.closesAt.toISOString(), drawAt: round.drawAt.toISOString(),
            seedCommitment: round.seedCommitment
        })));
    }
    catch (error) {
        next(error);
    }
});
app.get('/api/games/results', requireTelegramUser, async (_req, res, next) => {
    try {
        const results = await listRecentDraws(20);
        res.json(results.map(({ round, draw }) => ({
            roundId: round._id.toHexString(),
            game: round.game,
            drawAt: draw.createdAt.toISOString(),
            numbers: draw.numbers,
            poolSantim: round.poolSantim.toString(),
            seedCommitment: round.seedCommitment,
            seedReveal: draw.seedReveal
        })));
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/games/rounds/:roundId/entries', requireTelegramUser, async (req, res, next) => {
    try {
        const body = z.object({ selections: z.array(z.number().int()).max(10).default([]) }).parse(req.body);
        res.status(201).json(await buyGameEntry(req.account, routeId(req.params.roundId), body.selections));
    }
    catch (error) {
        next(error);
    }
});
app.get('/api/games/entries', requireTelegramUser, async (req, res, next) => {
    try {
        const [tickets, cards] = await Promise.all([findUserTickets(req.account._id), findUserCards(req.account._id)]);
        res.json({
            tickets: tickets.map((ticket) => ({ id: ticket._id.toHexString(), roundId: ticket.roundId.toHexString(), game: ticket.game, selections: ticket.selections, createdAt: ticket.createdAt.toISOString() })),
            cards: cards.map((card) => ({ id: card._id.toHexString(), roundId: card.roundId.toHexString(), numbers: card.numbers, createdAt: card.createdAt.toISOString() }))
        });
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/withdrawals', requireTelegramUser, async (req, res, next) => {
    try {
        const body = z.object({ amountSantim: z.number().int().safe().positive().max(10000000), destination: z.string().min(5).max(100) }).parse(req.body);
        const withdrawal = await requestWithdrawal(req.account._id, body.amountSantim, body.destination);
        res.status(201).json({ id: withdrawal._id.toHexString(), status: withdrawal.status });
    }
    catch (error) {
        next(error);
    }
});
app.patch('/api/me/responsible-gaming-limit', requireTelegramUser, async (req, res, next) => {
    try {
        const body = z.object({ dailyLimitSantim: z.number().int().safe().min(1000).max(10000000) }).parse(req.body);
        if (!(await setDailyLimit(req.account._id, body.dailyLimitSantim))) {
            throw new AppError(409, 'The daily limit can only be reduced. Increases are disabled for responsible play.', 'LIMIT_INCREASE_NOT_ALLOWED');
        }
        res.json({ dailyLimitSantim: String(body.dailyLimitSantim) });
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/admin/games/rounds', requireTelegramUser, requireAdmin, async (req, res, next) => {
    try {
        const body = roundSchema.parse(req.body);
        const round = await scheduleRound(body.game, body.ticketPriceSantim, new Date(body.opensAt), new Date(body.closesAt), new Date(body.drawAt));
        res.status(201).json({ id: round._id.toHexString(), seedCommitment: round.seedCommitment });
    }
    catch (error) {
        next(error);
    }
});
app.get('/api/admin/withdrawals', requireTelegramUser, requireAdmin, async (_req, res, next) => {
    try {
        const withdrawals = await listWithdrawals(100);
        res.json(withdrawals.map((entry) => ({ id: entry._id.toHexString(), userId: entry.userId.toHexString(), amountSantim: entry.amountSantim.toString(), destination: entry.destination, status: entry.status, createdAt: entry.createdAt.toISOString() })));
    }
    catch (error) {
        next(error);
    }
});
app.get('/api/admin/deposits', requireTelegramUser, requireAdmin, async (_req, res, next) => {
    try {
        const deposits = await listAdminDeposits();
        res.json(deposits.map((deposit) => ({
            id: deposit._id.toHexString(),
            userId: deposit.userId.toHexString(),
            amountSantim: deposit.amountSantim.toString(),
            method: deposit.method,
            status: deposit.status,
            receiptText: deposit.receiptText ?? null,
            receiptUrl: deposit.receiptUrl ?? null,
            createdAt: deposit.createdAt.toISOString(),
            submittedAt: deposit.submittedAt?.toISOString() ?? null,
            reviewedAt: deposit.reviewedAt?.toISOString() ?? null,
            reviewedBy: deposit.reviewedBy ?? null,
            reviewNote: deposit.reviewNote ?? null
        })));
    }
    catch (error) {
        next(error);
    }
});
app.patch('/api/admin/deposits/:id', requireTelegramUser, requireAdmin, async (req, res, next) => {
    try {
        const body = z.object({
            status: z.enum(['approved', 'rejected']),
            reviewNote: z.string().trim().max(500).optional()
        }).parse(req.body);
        const deposit = await reviewManualDeposit(routeId(req.params.id), req.telegramUser.id, body.status, body.reviewNote);
        res.json({ id: deposit._id.toHexString(), status: deposit.status, reviewedAt: deposit.reviewedAt?.toISOString() });
    }
    catch (error) {
        next(error);
    }
});
app.patch('/api/admin/withdrawals/:id', requireTelegramUser, requireAdmin, async (req, res, next) => {
    try {
        const body = z.object({ status: z.enum(['approved', 'rejected', 'paid']) }).parse(req.body);
        const withdrawal = await setWithdrawalStatus(routeId(req.params.id), body.status);
        res.json({ id: withdrawal._id.toHexString(), status: withdrawal.status });
    }
    catch (error) {
        next(error);
    }
});
app.post('/api/telegram/webhook', (req, res, next) => {
    if (!telegramWebhookHandler || !config.TELEGRAM_WEBHOOK_SECRET) {
        res.sendStatus(503);
        return;
    }
    if (req.header('x-telegram-bot-api-secret-token') !== config.TELEGRAM_WEBHOOK_SECRET) {
        res.sendStatus(401);
        return;
    }
    telegramWebhookHandler(req, res, next);
});
app.use('/api', (_req, _res, next) => next(new AppError(404, 'API route not found.', 'NOT_FOUND')));
const errorHandler = (error, _req, res, _next) => {
    if (error instanceof z.ZodError) {
        res.status(400).json({
            error: 'INVALID_REQUEST',
            message: 'Request validation failed.',
            details: error.issues.map((issue) => ({ path: issue.path.map(String), code: issue.code, message: issue.message }))
        });
        return;
    }
    if (error instanceof AppError) {
        res.status(error.status).json({ error: error.code, message: error.message });
        return;
    }
    console.error('Unhandled request error', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' });
};
app.use(errorHandler);
export { app };
