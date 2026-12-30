import { Long, ObjectId } from 'mongodb';
import { getDatabase } from '../client.js';
export async function upsertTelegramUser(profile, defaultLimitSantim, session) {
    const db = getDatabase();
    const now = new Date();
    await db.collection('users').updateOne({ telegramId: profile.id }, {
        $set: { firstName: profile.first_name, ...(profile.last_name ? { lastName: profile.last_name } : {}), ...(profile.username ? { username: profile.username } : {}) },
        $setOnInsert: {
            createdAt: now, dailyLimitSantim: Long.fromNumber(defaultLimitSantim), limitResetAt: now,
            dailySpendDate: now.toISOString().slice(0, 10), dailySpentSantim: Long.ZERO
        }
    }, { upsert: true, session });
    const user = await db.collection('users').findOne({ telegramId: profile.id }, { session });
    if (!user)
        throw new Error('Failed to retrieve user after upsert.');
    await db.collection('wallets').updateOne({ userId: user._id }, { $setOnInsert: { balanceSantim: Long.ZERO, updatedAt: now } }, { upsert: true, session });
    return user;
}
export async function findUserById(id) {
    if (!ObjectId.isValid(id))
        return null;
    return getDatabase().collection('users').findOne({ _id: new ObjectId(id) });
}
export async function setDailyLimit(userId, limitSantim) {
    const result = await getDatabase().collection('users').updateOne({ _id: userId, dailyLimitSantim: { $gte: Long.fromNumber(limitSantim) } }, { $set: { dailyLimitSantim: Long.fromNumber(limitSantim) } });
    return result.matchedCount === 1;
}
