// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../web/src/App';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Mini App onboarding', () => {
  it('explains that users must open the app inside Telegram', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Valid Telegram Mini App authentication is required.' })
    })));

    render(<App />);
    expect(await screen.findByText(/Open LuckyDraw inside Telegram/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Small picks/ })).toBeTruthy();
  });

  it('starts a 50 ETB CBE deposit and submits receipt text for admin review', async () => {
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
      if (path === '/api/me') return { ok: true, status: 200, json: async () => ({ firstName: 'Ada', isAdmin: false, dailyLimitSantim: '100000' }) };
      if (path === '/api/games/rounds' || path === '/api/games/results') return { ok: true, status: 200, json: async () => [] };
      if (path === '/api/wallet') return { ok: true, status: 200, json: async () => ({ balanceSantim: '0', transactions: [] }) };
      if (path === '/api/deposits' && init?.method === 'POST') {
        expect(body).toEqual({ amountSantim: 5000, method: 'cbe' });
        return {
          ok: true,
          status: 201,
          json: async () => ({ id: 'deposit-id', amountSantim: '5000', method: 'cbe', status: 'awaiting_receipt', expiresAt, destination: '1000332273648' })
        };
      }
      if (path === '/api/deposits/deposit-id/receipt') {
        expect(body.receiptText).toBe('CBE transfer complete reference 12345');
        return { ok: true, status: 200, json: async () => ({ id: 'deposit-id', status: 'pending_review' }) };
      }
      if (path === '/api/deposits') return { ok: true, status: 200, json: async () => [] };
      return { ok: false, status: 404, json: async () => ({ message: 'Unexpected test request.' }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
    fireEvent.change(screen.getAllByLabelText('Amount (ETB)')[0]!, { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Choose transfer method'), { target: { value: 'cbe' } });
    fireEvent.click(screen.getByRole('button', { name: /Start deposit request/ }));

    expect(await screen.findByText('1000332273648')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Telebirr SMS or CBE receipt text'), {
      target: { value: 'CBE transfer complete reference 12345' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit receipt for review/ }));

    await waitFor(() => expect(screen.getByText(/pending admin verification/)).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('/api/deposits/deposit-id/receipt', expect.objectContaining({ method: 'POST' }));
  });
});
