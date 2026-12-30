import { createHash, createHmac, randomBytes } from 'node:crypto';
import { Long, ObjectId } from 'mongodb';
import { withTransaction } from '../db/client.js';
import {
  activateDueRounds, reserveRoundEntry, closeExpiredRounds, createRound, findRound, getRoundEntries, insertBingoCard, insertTicket,
  listRounds, listRoundsReadyForDraw, commitRoundSettlement
} from '../db/repositories/games.js';
import { changeBalance, consumeDailyLimit, insertLedgerEntry } from '../db/repositories/wallets.js';
import { AppError } from '../lib/errors.js';
import type { GameRoundDocument, UserDocument } from '../db/collections/types.js';

export type GameKind = GameRoundDocument['game'];
export interface RoundPayout {
  userId: ObjectId;
  amountSantim: number;
  kind: 'prize' | 'refund';
}

export function calculateRoundPayouts(entryUserIds: ObjectId[], winningUserIds: ObjectId[], ticketPriceSantim: number, poolSantim: bigint): Map<string, RoundPayout> {
  if (!Number.isSafeInteger(ticketPriceSantim) || ticketPriceSantim <= 0 ||
    poolSantim !== BigInt(entryUserIds.length) * BigInt(ticketPriceSantim)) {
    throw new Error('Round pool does not match its entries.');
  }
  const counts = new Map<string, { userId: ObjectId; count: number }>();
  for (const userId of winningUserIds) {
    const key = userId.toHexString();
    const previous = counts.get(key);
    counts.set(key, { userId, count: (previous?.count ?? 0) + 1 });
  }
  const payouts = new Map<string, RoundPayout>();
  if (counts.size === 0) {
    const refundCounts = new Map<string, { userId: ObjectId; count: number }>();
    for (const userId of entryUserIds) {
      const key = userId.toHexString();
      const previous = refundCounts.get(key);
      refundCounts.set(key, { userId, count: (previous?.count ?? 0) + 1 });
    }
    for (const [key, refund] of refundCounts) {
      const amount = BigInt(refund.count) * BigInt(ticketPriceSantim);
      if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Round refund exceeds supported range.');
      payouts.set(key, { userId: refund.userId, amountSantim: Number(amount), kind: 'refund' });
    }
    return payouts;
  }

  let remaining = poolSantim;
  let remainingEntries = winningUserIds.length;
  for (const [key, winner] of counts) {
    const amount = remainingEntries === winner.count ? remaining : remaining * BigInt(winner.count) / BigInt(remainingEntries);
    if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Round payout exceeds supported range.');
    payouts.set(key, { userId: winner.userId, amountSantim: Number(amount), kind: 'prize' });
    remaining -= amount;
    remainingEntries -= winner.count;
  }
  return payouts;
}

export async function scheduleRound(game: GameKind, ticketPriceSantim: number, opensAt: Date, closesAt: Date, drawAt: Date): Promise<GameRoundDocument> {
  if (!Number.isSafeInteger(ticketPriceSantim) || ticketPriceSantim <= 0 || closesAt <= opensAt || drawAt < closesAt) {
    throw new AppError(400, 'Round dates or ticket price are invalid.');
  }
  const seedSecret = randomBytes(32).toString('hex');
  return createRound({
    game, state: opensAt <= new Date() ? 'open' : 'scheduled', ticketPriceSantim: Long.fromNumber(ticketPriceSantim),
    opensAt, closesAt, drawAt, seedSecret, seedCommitment: createHash('sha256').update(seedSecret).digest('hex')
  });
}

export function validateNumbers(game: GameKind, picks: number[]): void {
  const max = game === 'lottery' ? 35 : 80;
  if (game === 'bingo') throw new AppError(400, 'Bingo uses generated cards, not number selections.');
  const validCount = game === 'lottery' ? picks.length === 5 : picks.length >= 1 && picks.length <= 10;
  if (!validCount || new Set(picks).size !== picks.length || picks.some((number) => !Number.isInteger(number) || number < 1 || number > max)) {
    throw new AppError(400, game === 'lottery' ? 'Lottery selection must contain 5 unique numbers from 1 to 35.' : 'Keno selection must contain 1 to 10 unique numbers from 1 to 80.');
  }
}

export async function buyGameEntry(user: UserDocument, roundId: string, picks: number[] = []): Promise<{ ticketId: string; card?: number[][] }> {
  const round = await findRound(roundId);
  if (!round || round.state !== 'open' || round.closesAt <= new Date()) throw new AppError(409, 'This round is not open for entry.', 'ROUND_CLOSED');
  if (round.game !== 'bingo') validateNumbers(round.game, picks);
  const ticketId = new ObjectId();
  const card = round.game === 'bingo' ? generateBingoCard() : undefined;
  await withTransaction(async (session) => {
    await reserveRoundEntry(round._id, round.ticketPriceSantim.toNumber(), new Date(), session);
    const withinLimit = await consumeDailyLimit(user._id, user.dailyLimitSantim, round.ticketPriceSantim.toNumber(), session);
    if (!withinLimit) throw new AppError(409, 'This purchase would exceed your daily responsible gaming limit.', 'DAILY_LIMIT_EXCEEDED');
    const wallet = await changeBalance(user._id, -round.ticketPriceSantim.toNumber(), session);
    await insertLedgerEntry({
      userId: user._id, walletId: wallet._id, kind: 'ticket_purchase', amountSantim: Long.fromNumber(-round.ticketPriceSantim.toNumber()),
      balanceAfterSantim: wallet.balanceSantim, reference: `ticket:${ticketId.toHexString()}`, createdAt: new Date(), metadata: { roundId }
    }, session);
    if (card) await insertBingoCard({ roundId: round._id, userId: user._id, numbers: card }, session);
    else await insertTicket({ roundId: round._id, userId: user._id, game: round.game, selections: picks }, session);
  });
  return { ticketId: ticketId.toHexString(), ...(card ? { card } : {}) };
}

function generateBingoCard(): number[][] {
  const columns = Array.from({ length: 5 }, (_, column) => {
    const min = column * 15 + 1;
    const values = Array.from({ length: 15 }, (_, index) => min + index);
    for (let i = values.length - 1; i > 0; i--) {
      const j = randomBytes(4).readUInt32BE(0) % (i + 1);
      [values[i], values[j]] = [values[j]!, values[i]!];
    }
    return values.slice(0, 5);
  });
  return Array.from({ length: 5 }, (_, row) => Array.from({ length: 5 }, (_, column) => row === 2 && column === 2 ? 0 : columns[column]![row]!));
}

export function hasBingo(card: number[][], drawn: Set<number>): boolean {
  const marked = (row: number, column: number): boolean => {
    const number = card[row]?.[column];
    return number === 0 || (number !== undefined && drawn.has(number));
  };
  const lines = [
    ...Array.from({ length: 5 }, (_, row) => Array.from({ length: 5 }, (_, column) => marked(row, column))),
    ...Array.from({ length: 5 }, (_, column) => Array.from({ length: 5 }, (_, row) => marked(row, column))),
    Array.from({ length: 5 }, (_, index) => marked(index, index)),
    Array.from({ length: 5 }, (_, index) => marked(index, 4 - index))
  ];
  return lines.some((line) => line.every(Boolean));
}

export async function getAvailableRounds(): Promise<ReturnType<typeof listRounds>> {
  return listRounds();
}

function scoreKeno(selections: number[], drawn: Set<number>): number {
  return selections.filter((value) => drawn.has(value)).length;
}

export async function processDueRounds(now = new Date()): Promise<void> {
  await activateDueRounds(now);
  await closeExpiredRounds(now);
  const dueRounds = await listRoundsReadyForDraw(now);
  for (const round of dueRounds) {
    const numbers = deriveDraw(round.seedSecret, round.game);
    const drawn = new Set(numbers);
    const { tickets, cards } = await getRoundEntries(round._id);
    const entries = round.game === 'bingo' ? cards.map((card) => ({ userId: card.userId, score: hasBingo(card.numbers, drawn) ? 1 : 0 })) :
      tickets.map((ticket) => ({ userId: ticket.userId, score: round.game === 'lottery' ? Number(ticket.selections.every((number) => drawn.has(number))) : scoreKeno(ticket.selections, drawn) }));
    const winningScore = round.game === 'bingo' || round.game === 'lottery' ? 1 : Math.max(0, ...entries.map((entry) => entry.score));
    const winners = entries.filter((entry) => winningScore > 0 && entry.score === winningScore);
    const entryCount = round.game === 'bingo' ? cards.length : tickets.length;
    const expectedPool = BigInt(entryCount) * BigInt(round.ticketPriceSantim.toString());
    const payoutPool = BigInt(round.poolSantim.toString());
    if (payoutPool !== expectedPool) throw new Error(`Round ${round._id.toHexString()} pool does not match its entries.`);
    const payouts = calculateRoundPayouts(
      entries.map((entry) => entry.userId),
      winners.map((winner) => winner.userId),
      round.ticketPriceSantim.toNumber(),
      payoutPool
    );
    await commitRoundSettlement(round, numbers, payouts);
  }
}

export function deriveDraw(seedSecret: string, game: GameKind): number[] {
  const amount = game === 'bingo' ? 30 : game === 'lottery' ? 5 : 20;
  const max = game === 'lottery' ? 35 : game === 'bingo' ? 75 : 80;
  const pool = Array.from({ length: max }, (_, i) => i + 1);
  let counter = 0;
  const randomBelow = (bound: number): number => {
    const space = 0x100000000;
    const ceiling = Math.floor(space / bound) * bound;
    while (true) {
      const digest = createHmac('sha256', seedSecret).update(String(counter++)).digest();
      const value = digest.readUInt32BE(0);
      if (value < ceiling) return value % bound;
    }
  };
  for (let i = pool.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, amount);
}

export function seedCommitment(seed: string): string {
  return createHash('sha256').update(seed).digest('hex');
}

export { generateBingoCard };
