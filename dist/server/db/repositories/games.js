import { Long, ObjectId } from 'mongodb';
import { getDatabase, withTransaction } from '../client.js';
import { AppError } from '../../lib/errors.js';
export async function createRound(input) {
    const round = { _id: new ObjectId(), ...input, poolSantim: Long.ZERO, createdAt: new Date() };
    await getDatabase().collection('game_rounds').insertOne(round);
    return round;
}
export async function findRound(id) {
    if (!ObjectId.isValid(id))
        return null;
    return getDatabase().collection('game_rounds').findOne({ _id: new ObjectId(id) });
}
export async function listRecentDraws(limit) {
    const db = getDatabase();
    const rounds = await db.collection('game_rounds')
        .find({ state: 'drawn' })
        .sort({ drawAt: -1 })
        .limit(limit)
        .toArray();
    const results = await Promise.all(rounds.map(async (round) => {
        const draw = await db.collection('draws').findOne({ roundId: round._id });
        return draw ? { round, draw } : null;
    }));
    return results.filter((result) => result !== null);
}
export async function listOpenRounds() {
    return getDatabase().collection('game_rounds').find({ state: 'open' }).sort({ closesAt: 1 }).toArray();
}
export async function activateScheduledRounds(now) {
    await getDatabase().collection('game_rounds').updateMany({ state: 'scheduled', opensAt: { $lte: now }, closesAt: { $gt: now } }, { $set: { state: 'open' } });
}
export async function listRounds() {
    return getDatabase().collection('game_rounds').find({ state: { $in: ['open', 'scheduled'] } }).sort({ opensAt: 1 }).limit(50).toArray();
}
export async function insertTicket(input, session) {
    const ticket = { _id: new ObjectId(), ...input, createdAt: new Date() };
    await getDatabase().collection('tickets').insertOne(ticket, { session });
    return ticket;
}
export async function insertBingoCard(input, session) {
    const card = { _id: new ObjectId(), ...input, createdAt: new Date() };
    await getDatabase().collection('bingo_cards').insertOne(card, { session });
    return card;
}
export async function reserveRoundEntry(roundId, amountSantim, now, session) {
    const result = await getDatabase().collection('game_rounds').updateOne({
        _id: roundId, state: 'open', closesAt: { $gt: now },
        poolSantim: { $lte: Long.fromNumber(Number.MAX_SAFE_INTEGER - amountSantim) }
    }, { $inc: { poolSantim: Long.fromNumber(amountSantim) } }, { session });
    if (result.modifiedCount !== 1)
        throw new AppError(409, 'Round has closed or reached its supported pool limit.', 'ROUND_CLOSED');
}
export async function findUserTickets(userId) {
    return getDatabase().collection('tickets').find({ userId }).sort({ createdAt: -1 }).limit(100).toArray();
}
export async function findUserCards(userId) {
    return getDatabase().collection('bingo_cards').find({ userId }).sort({ createdAt: -1 }).limit(100).toArray();
}
export async function getRoundEntries(roundId) {
    const db = getDatabase();
    const [tickets, cards] = await Promise.all([
        db.collection('tickets').find({ roundId }).toArray(),
        db.collection('bingo_cards').find({ roundId }).toArray()
    ]);
    return { tickets, cards };
}
export async function closeExpiredRounds(now) {
    const rounds = await getDatabase().collection('game_rounds').find({ state: 'open', closesAt: { $lte: now } }).toArray();
    for (const round of rounds) {
        await getDatabase().collection('game_rounds').updateOne({ _id: round._id, state: 'open' }, { $set: { state: 'closed' } });
    }
    return rounds;
}
export async function listRoundsReadyForDraw(now) {
    return getDatabase().collection('game_rounds').find({ state: 'closed', drawAt: { $lte: now } }).toArray();
}
export async function activateDueRounds(now) {
    await getDatabase().collection('game_rounds').updateMany({ state: 'scheduled', opensAt: { $lte: now }, closesAt: { $gt: now } }, { $set: { state: 'open' } });
}
export async function commitRoundSettlement(round, numbers, payouts) {
    const payoutTotal = [...payouts.values()].reduce((total, payout) => total + BigInt(payout.amountSantim), 0n);
    if (payoutTotal !== BigInt(round.poolSantim.toString())) {
        throw new Error(`Round ${round._id.toHexString()} payout total does not match its recorded pool.`);
    }
    await withTransaction(async (session) => {
        const db = getDatabase();
        await db.collection('draws').insertOne({
            _id: new ObjectId(), roundId: round._id, numbers, seedReveal: round.seedSecret, createdAt: new Date()
        }, { session });
        const updated = await db.collection('game_rounds').updateOne({ _id: round._id, state: { $in: ['closed', 'open'] } }, { $set: { state: 'drawn', seedReveal: round.seedSecret } }, { session });
        if (updated.modifiedCount !== 1)
            throw new Error('Round was settled concurrently.');
        for (const [userKey, payout] of payouts) {
            if (payout.amountSantim <= 0)
                continue;
            const wallet = await db.collection('wallets').findOneAndUpdate({ userId: payout.userId, balanceSantim: { $lte: Long.fromNumber(Number.MAX_SAFE_INTEGER - payout.amountSantim) } }, { $inc: { balanceSantim: Long.fromNumber(payout.amountSantim) }, $set: { updatedAt: new Date() } }, { returnDocument: 'after', session });
            if (!wallet)
                throw new Error('Winner wallet was not found.');
            const payoutId = new ObjectId();
            await db.collection('payouts').insertOne({
                _id: payoutId, roundId: round._id, userId: payout.userId, amountSantim: Long.fromNumber(payout.amountSantim),
                ledgerEntryId: payoutId, kind: payout.kind, createdAt: new Date()
            }, { session });
            await db.collection('ledger_entries').insertOne({
                _id: payoutId, userId: payout.userId, walletId: wallet._id, kind: payout.kind === 'prize' ? 'prize' : 'adjustment',
                amountSantim: Long.fromNumber(payout.amountSantim), balanceAfterSantim: wallet.balanceSantim,
                reference: `${payout.kind}:${round._id.toHexString()}:${userKey}`, createdAt: new Date(),
                metadata: { roundId: round._id.toHexString(), ...(payout.kind === 'refund' ? { reason: 'no_winning_entry' } : {}) }
            }, { session });
        }
    });
}
