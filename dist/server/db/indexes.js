export async function initializeIndexes(db) {
    await Promise.all([
        db.collection('users').createIndex({ telegramId: 1 }, { unique: true }),
        db.collection('wallets').createIndex({ userId: 1 }, { unique: true }),
        db.collection('ledger_entries').createIndex({ reference: 1 }, { unique: true }),
        db.collection('ledger_entries').createIndex({ userId: 1, createdAt: -1 }),
        db.collection('payments').createIndex({ txRef: 1 }, { unique: true }),
        db.collection('deposits').createIndex({ userId: 1, createdAt: -1 }),
        db.collection('deposits').createIndex({ status: 1, createdAt: -1 }),
        db.collection('deposits').createIndex({ status: 1, expiresAt: 1 }),
        db.collection('withdrawals').createIndex({ userId: 1, createdAt: -1 }),
        db.collection('withdrawals').createIndex({ status: 1, createdAt: -1 }),
        db.collection('game_rounds').createIndex({ state: 1, opensAt: 1 }),
        db.collection('game_rounds').createIndex({ state: 1, closesAt: 1 }),
        db.collection('game_rounds').createIndex({ state: 1, drawAt: 1 }),
        db.collection('tickets').createIndex({ roundId: 1, userId: 1, createdAt: -1 }),
        db.collection('tickets').createIndex({ userId: 1, createdAt: -1 }),
        db.collection('bingo_cards').createIndex({ roundId: 1, userId: 1 }),
        db.collection('bingo_cards').createIndex({ userId: 1, createdAt: -1 }),
        db.collection('draws').createIndex({ roundId: 1 }, { unique: true }),
        db.collection('payouts').createIndex({ roundId: 1, userId: 1 }, { unique: true })
    ]);
}
