import { Long, ObjectId } from 'mongodb';
import { getDatabase, withTransaction } from '../client.js';
import type { BingoCardDocument, DrawDocument, GameRoundDocument, LedgerEntryDocument, PayoutDocument, TicketDocument, WalletDocument } from '../collections/types.js';
import { AppError } from '../../lib/errors.js';

export async function createRound(input: Omit<GameRoundDocument, '_id' | 'createdAt' | 'poolSantim'>): Promise<GameRoundDocument> {
  const round: GameRoundDocument = { _id: new ObjectId(), ...input, poolSantim: Long.ZERO, createdAt: new Date() };
  await getDatabase().collection<GameRoundDocument>('game_rounds').insertOne(round);
  return round;
}

export async function findRound(id: string): Promise<GameRoundDocument | null> {
  if (!ObjectId.isValid(id)) return null;
  return getDatabase().collection<GameRoundDocument>('game_rounds').findOne({ _id: new ObjectId(id) });
}

export async function listRecentDraws(limit: number): Promise<Array<{ round: GameRoundDocument; draw: DrawDocument }>> {
  const db = getDatabase();
  const rounds = await db.collection<GameRoundDocument>('game_rounds')
    .find({ state: 'drawn' })
    .sort({ drawAt: -1 })
    .limit(limit)
    .toArray();
  const results = await Promise.all(rounds.map(async (round) => {
    const draw = await db.collection<DrawDocument>('draws').findOne({ roundId: round._id });
    return draw ? { round, draw } : null;
  }));
  return results.filter((result): result is { round: GameRoundDocument; draw: DrawDocument } => result !== null);
}

export async function listOpenRounds(): Promise<GameRoundDocument[]> {
  return getDatabase().collection<GameRoundDocument>('game_rounds').find({ state: 'open' }).sort({ closesAt: 1 }).toArray();
}

export async function activateScheduledRounds(now: Date): Promise<void> {
  await getDatabase().collection<GameRoundDocument>('game_rounds').updateMany(
    { state: 'scheduled', opensAt: { $lte: now }, closesAt: { $gt: now } },
    { $set: { state: 'open' } }
  );
}

export async function listRounds(): Promise<GameRoundDocument[]> {
  return getDatabase().collection<GameRoundDocument>('game_rounds').find({ state: { $in: ['open', 'scheduled'] } }).sort({ opensAt: 1 }).limit(50).toArray();
}

export async function insertTicket(input: Omit<TicketDocument, '_id' | 'createdAt'>, session: import('mongodb').ClientSession): Promise<TicketDocument> {
  const ticket: TicketDocument = { _id: new ObjectId(), ...input, createdAt: new Date() };
  await getDatabase().collection<TicketDocument>('tickets').insertOne(ticket, { session });
  return ticket;
}

export async function insertBingoCard(input: Omit<BingoCardDocument, '_id' | 'createdAt'>, session: import('mongodb').ClientSession): Promise<BingoCardDocument> {
  const card: BingoCardDocument = { _id: new ObjectId(), ...input, createdAt: new Date() };
  await getDatabase().collection<BingoCardDocument>('bingo_cards').insertOne(card, { session });
  return card;
}

export async function reserveRoundEntry(roundId: ObjectId, amountSantim: number, now: Date, session: import('mongodb').ClientSession): Promise<void> {
  const result = await getDatabase().collection<GameRoundDocument>('game_rounds').updateOne(
    {
      _id: roundId, state: 'open', closesAt: { $gt: now },
      poolSantim: { $lte: Long.fromNumber(Number.MAX_SAFE_INTEGER - amountSantim) }
    },
    { $inc: { poolSantim: Long.fromNumber(amountSantim) } },
    { session }
  );
  if (result.modifiedCount !== 1) throw new AppError(409, 'Round has closed or reached its supported pool limit.', 'ROUND_CLOSED');
}

export async function findUserTickets(userId: ObjectId): Promise<TicketDocument[]> {
  return getDatabase().collection<TicketDocument>('tickets').find({ userId }).sort({ createdAt: -1 }).limit(100).toArray();
}

export async function findUserCards(userId: ObjectId): Promise<BingoCardDocument[]> {
  return getDatabase().collection<BingoCardDocument>('bingo_cards').find({ userId }).sort({ createdAt: -1 }).limit(100).toArray();
}

export async function getRoundEntries(roundId: ObjectId): Promise<{ tickets: TicketDocument[]; cards: BingoCardDocument[] }> {
  const db = getDatabase();
  const [tickets, cards] = await Promise.all([
    db.collection<TicketDocument>('tickets').find({ roundId }).toArray(),
    db.collection<BingoCardDocument>('bingo_cards').find({ roundId }).toArray()
  ]);
  return { tickets, cards };
}

export async function closeExpiredRounds(now: Date): Promise<GameRoundDocument[]> {
  const rounds = await getDatabase().collection<GameRoundDocument>('game_rounds').find({ state: 'open', closesAt: { $lte: now } }).toArray();
  for (const round of rounds) {
    await getDatabase().collection<GameRoundDocument>('game_rounds').updateOne({ _id: round._id, state: 'open' }, { $set: { state: 'closed' } });
  }
  return rounds;
}

export async function listRoundsReadyForDraw(now: Date): Promise<GameRoundDocument[]> {
  return getDatabase().collection<GameRoundDocument>('game_rounds').find({ state: 'closed', drawAt: { $lte: now } }).toArray();
}

export async function activateDueRounds(now: Date): Promise<void> {
  await getDatabase().collection<GameRoundDocument>('game_rounds').updateMany(
    { state: 'scheduled', opensAt: { $lte: now }, closesAt: { $gt: now } },
    { $set: { state: 'open' } }
  );
}

export async function commitRoundSettlement(round: GameRoundDocument, numbers: number[], payouts: Map<string, { userId: ObjectId; amountSantim: number; kind: 'prize' | 'refund' }>): Promise<void> {
  const payoutTotal = [...payouts.values()].reduce((total, payout) => total + BigInt(payout.amountSantim), 0n);
  if (payoutTotal !== BigInt(round.poolSantim.toString())) {
    throw new Error(`Round ${round._id.toHexString()} payout total does not match its recorded pool.`);
  }
  await withTransaction(async (session) => {
    const db = getDatabase();
    await db.collection<DrawDocument>('draws').insertOne({
      _id: new ObjectId(), roundId: round._id, numbers, seedReveal: round.seedSecret, createdAt: new Date()
    }, { session });
    const updated = await db.collection<GameRoundDocument>('game_rounds').updateOne(
      { _id: round._id, state: { $in: ['closed', 'open'] } },
      { $set: { state: 'drawn', seedReveal: round.seedSecret } },
      { session }
    );
    if (updated.modifiedCount !== 1) throw new Error('Round was settled concurrently.');
    for (const [userKey, payout] of payouts) {
      if (payout.amountSantim <= 0) continue;
      const wallet = await db.collection<WalletDocument>('wallets').findOneAndUpdate(
        { userId: payout.userId, balanceSantim: { $lte: Long.fromNumber(Number.MAX_SAFE_INTEGER - payout.amountSantim) } },
        { $inc: { balanceSantim: Long.fromNumber(payout.amountSantim) }, $set: { updatedAt: new Date() } },
        { returnDocument: 'after', session }
      );
      if (!wallet) throw new Error('Winner wallet was not found.');
      const payoutId = new ObjectId();
      await db.collection<PayoutDocument>('payouts').insertOne({
        _id: payoutId, roundId: round._id, userId: payout.userId, amountSantim: Long.fromNumber(payout.amountSantim),
        ledgerEntryId: payoutId, kind: payout.kind, createdAt: new Date()
      }, { session });
      await db.collection<LedgerEntryDocument>('ledger_entries').insertOne({
        _id: payoutId, userId: payout.userId, walletId: wallet._id, kind: payout.kind === 'prize' ? 'prize' : 'adjustment',
        amountSantim: Long.fromNumber(payout.amountSantim), balanceAfterSantim: wallet.balanceSantim,
        reference: `${payout.kind}:${round._id.toHexString()}:${userKey}`, createdAt: new Date(),
        metadata: { roundId: round._id.toHexString(), ...(payout.kind === 'refund' ? { reason: 'no_winning_entry' } : {}) }
      }, { session });
    }
  });
}
