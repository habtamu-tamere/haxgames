import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isValidTelegramInitData } from '../server/middleware/telegramAuth.js';

function signedInitData(botToken: string, user: object, authDate = Math.floor(Date.now() / 1000)): string {
  const params = new URLSearchParams({ auth_date: String(authDate), user: JSON.stringify(user) });
  const checkString = [...params.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  params.set('hash', createHmac('sha256', secret).update(checkString).digest('hex'));
  return params.toString();
}

describe('Telegram Mini App authentication data', () => {
  it('accepts a correctly signed, fresh user payload', () => {
    expect(isValidTelegramInitData(signedInitData('test-token', { id: 42, first_name: 'Ada' }), 'test-token', 300)?.id).toBe('42');
  });

  it('rejects tampered payload and expired authentication data', () => {
    const signed = signedInitData('test-token', { id: 42, first_name: 'Ada' });
    expect(isValidTelegramInitData(signed.replace('Ada', 'Eve'), 'test-token', 300)).toBeNull();
    expect(isValidTelegramInitData(signedInitData('test-token', { id: 42, first_name: 'Ada' }, 1), 'test-token', 300)).toBeNull();
  });
});
