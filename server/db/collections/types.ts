import type { ObjectId, Long } from 'mongodb';

export interface UserDocument {
  _id: ObjectId;
  telegramId: string;
  username?: string;
  firstName: string;
  lastName?: string;
  createdAt: Date;
  dailyLimitSantim: Long;
  limitResetAt: Date;
  dailySpendDate: string;
  dailySpentSantim: Long;
}

export interface WalletDocument {
  _id: ObjectId;
  userId: ObjectId;
  balanceSantim: Long;
  updatedAt: Date;
}

export interface LedgerEntryDocument {
  _id: ObjectId;
  userId: ObjectId;
  walletId: ObjectId;
  kind: 'deposit' | 'withdrawal' | 'ticket_purchase' | 'prize' | 'adjustment';
  amountSantim: Long;
  balanceAfterSantim: Long;
  reference: string;
  createdAt: Date;
  metadata: Record<string, string>;
}

export interface PaymentDocument {
  _id: ObjectId;
  userId: ObjectId;
  txRef: string;
  amountSantim: Long;
  status: 'pending' | 'succeeded' | 'failed';
  checkoutUrl?: string;
  providerRef?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ManualDepositDocument {
  _id: ObjectId;
  userId: ObjectId;
  amountSantim: Long;
  method: 'telebirr' | 'cbe';
  status: 'awaiting_receipt' | 'pending_review' | 'approved' | 'rejected' | 'expired';
  receiptText?: string;
  receiptUrl?: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
  submittedAt?: Date;
  reviewedAt?: Date;
  reviewedBy?: string;
  reviewNote?: string;
}

export interface WithdrawalDocument {
  _id: ObjectId;
  userId: ObjectId;
  amountSantim: Long;
  destination: string;
  status: 'requested' | 'approved' | 'rejected' | 'paid';
  createdAt: Date;
  updatedAt: Date;
}

export interface GameRoundDocument {
  _id: ObjectId;
  game: 'lottery' | 'bingo' | 'keno';
  state: 'scheduled' | 'open' | 'closed' | 'drawn';
  ticketPriceSantim: Long;
  poolSantim: Long;
  opensAt: Date;
  closesAt: Date;
  drawAt: Date;
  seedCommitment: string;
  seedSecret: string;
  seedReveal?: string;
  createdAt: Date;
}

export interface TicketDocument {
  _id: ObjectId;
  roundId: ObjectId;
  userId: ObjectId;
  game: GameRoundDocument['game'];
  selections: number[];
  createdAt: Date;
}

export interface BingoCardDocument {
  _id: ObjectId;
  roundId: ObjectId;
  userId: ObjectId;
  numbers: number[][];
  createdAt: Date;
}

export interface DrawDocument {
  _id: ObjectId;
  roundId: ObjectId;
  numbers: number[];
  seedReveal: string;
  createdAt: Date;
}

export interface PayoutDocument {
  _id: ObjectId;
  roundId: ObjectId;
  userId: ObjectId;
  amountSantim: Long;
  ledgerEntryId: ObjectId;
  kind: 'prize' | 'refund';
  createdAt: Date;
}

export interface MigrationDocument {
  _id: string;
  appliedAt: Date;
}
