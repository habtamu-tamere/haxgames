import { describe, expect, it } from 'vitest';
import { ObjectId } from 'mongodb';
import { calculateRoundPayouts, deriveDraw, generateBingoCard, hasBingo, seedCommitment, validateNumbers } from '../server/services/gameService.js';
describe('auditable game primitives', () => {
    it('draws deterministic, unique values inside each game range', () => {
        const first = deriveDraw('seed-for-test', 'keno');
        expect(first).toEqual(deriveDraw('seed-for-test', 'keno'));
        expect(first).toHaveLength(20);
        expect(new Set(first).size).toBe(first.length);
        expect(first.every((number) => number >= 1 && number <= 80)).toBe(true);
    });
    it('creates valid bingo cards with a free center', () => {
        const card = generateBingoCard();
        expect(card).toHaveLength(5);
        expect(card.every((row) => row.length === 5)).toBe(true);
        expect(card[2]?.[2]).toBe(0);
        for (let column = 0; column < 5; column++) {
            const min = column * 15 + 1;
            const values = card.map((row) => row[column]).filter((value) => value !== 0);
            expect(values.every((value) => value >= min && value <= min + 14)).toBe(true);
            expect(new Set(values).size).toBe(values.length);
        }
    });
    it('recognizes a Bingo line with the free center', () => {
        const card = Array.from({ length: 5 }, (_, row) => Array.from({ length: 5 }, (_, column) => row * 5 + column + 1));
        card[2][2] = 0;
        expect(hasBingo(card, new Set([11, 12, 14, 15]))).toBe(true);
        expect(hasBingo(card, new Set([11, 12, 14]))).toBe(false);
    });
    it('commits to a seed by SHA-256', () => {
        expect(seedCommitment('seed')).toHaveLength(64);
        expect(seedCommitment('seed')).toBe(seedCommitment('seed'));
    });
    it('allows Keno selections from one through ten unique numbers', () => {
        expect(() => validateNumbers('keno', [7])).not.toThrow();
        expect(() => validateNumbers('keno', Array.from({ length: 10 }, (_, index) => index + 1))).not.toThrow();
        expect(() => validateNumbers('keno', [])).toThrow();
        expect(() => validateNumbers('keno', [1, 1])).toThrow();
        expect(() => validateNumbers('lottery', [1, 2, 3, 4])).toThrow();
    });
    it('allocates the whole pool to winning entries and refunds it when there are no winners', () => {
        const playerA = new ObjectId();
        const playerB = new ObjectId();
        const winning = calculateRoundPayouts([playerA, playerA, playerB], [playerA, playerB], 100, 300n);
        expect([...winning.values()].reduce((total, payout) => total + payout.amountSantim, 0)).toBe(300);
        expect(winning.get(playerA.toHexString())).toMatchObject({ amountSantim: 150, kind: 'prize' });
        expect(winning.get(playerB.toHexString())).toMatchObject({ amountSantim: 150, kind: 'prize' });
        const refunded = calculateRoundPayouts([playerA, playerA, playerB], [], 100, 300n);
        expect(refunded.get(playerA.toHexString())).toMatchObject({ amountSantim: 200, kind: 'refund' });
        expect(refunded.get(playerB.toHexString())).toMatchObject({ amountSantim: 100, kind: 'refund' });
    });
});
