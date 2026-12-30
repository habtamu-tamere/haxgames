export interface Round {
  id: string;
  game: 'lottery' | 'bingo' | 'keno';
  state: 'open' | 'scheduled';
  ticketPriceSantim: string;
  opensAt: string;
  closesAt: string;
  drawAt: string;
  seedCommitment: string;
}

export interface DrawResult {
  roundId: string;
  game: Round['game'];
  drawAt: string;
  numbers: number[];
  poolSantim: string;
  seedCommitment: string;
  seedReveal: string;
}

export interface ManualDeposit {
  id: string;
  amountSantim: string;
  method: 'telebirr' | 'cbe';
  status: 'awaiting_receipt' | 'pending_review' | 'approved' | 'rejected' | 'expired';
  expiresAt: string;
  destination?: string;
  createdAt?: string;
  submittedAt?: string | null;
}

export interface DepositInstructions extends ManualDeposit {
  destination: string;
}

export interface WalletResponse {
  balanceSantim: string;
  transactions: Array<{
    id: string;
    kind: string;
    amountSantim: string;
    balanceAfterSantim: string;
    reference: string;
    createdAt: string;
  }>;
}

const initData = window.Telegram?.WebApp?.initData ?? '';

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': initData,
      ...init?.headers
    }
  });
  const body: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && 'message' in body ? String(body.message) : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return body as T;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        ready(): void;
        expand(): void;
        close(): void;
      };
    };
  }
}
