import { MongoClient } from 'mongodb';
import { config } from '../lib/env.js';
import { ConfigurationError } from '../lib/errors.js';
import { initializeIndexes } from './indexes.js';
let client;
let db;
export async function connectDatabase() {
    if (db)
        return db;
    if (!config.MONGODB_URI)
        throw new ConfigurationError('MONGODB_URI is required to start the application.');
    client = new MongoClient(config.MONGODB_URI, { retryWrites: true });
    await client.connect();
    db = client.db(config.MONGODB_DB_NAME);
    await initializeIndexes(db);
    return db;
}
export function getDatabase() {
    if (!db)
        throw new Error('Database has not been initialized.');
    return db;
}
export function getMongoClient() {
    if (!client)
        throw new Error('Database has not been initialized.');
    return client;
}
export async function withTransaction(operation) {
    const session = getMongoClient().startSession();
    try {
        const unassigned = Symbol('unassigned');
        let result = unassigned;
        await session.withTransaction(async () => {
            result = await operation(session);
        });
        if (result === unassigned)
            throw new Error('Transaction completed without invoking its operation.');
        return result;
    }
    finally {
        await session.endSession();
    }
}
export async function closeDatabase() {
    await client?.close();
    client = undefined;
    db = undefined;
}
