import { describe, expect, it } from 'vitest';
import { DEPOSIT_RECEIPT_WINDOW_MS, MINIMUM_MANUAL_DEPOSIT_SANTIM, validateManualDepositAmount } from '../server/services/manualDepositService.js';
describe('manual deposit requirements', () => {
    it('uses a 50 ETB minimum and a ten-minute receipt window', () => {
        expect(MINIMUM_MANUAL_DEPOSIT_SANTIM).toBe(5000);
        expect(DEPOSIT_RECEIPT_WINDOW_MS).toBe(10 * 60 * 1000);
    });
    it('rejects amounts below 50 ETB and accepts the minimum', () => {
        expect(() => validateManualDepositAmount(4999)).toThrowError(expect.objectContaining({ status: 400, code: 'INVALID_DEPOSIT_AMOUNT' }));
        expect(() => validateManualDepositAmount(5000)).not.toThrow();
    });
});
