import { connectDatabase, getDatabase, closeDatabase } from './client.js';
import { migrationId, up } from './migrations/001-bootstrap.js';
await connectDatabase();
const db = getDatabase();
const migrations = db.collection('migrations');
if (!(await migrations.findOne({ _id: migrationId }))) {
    await up(db);
    await migrations.insertOne({ _id: migrationId, appliedAt: new Date() });
}
await closeDatabase();
