import type { Db } from 'mongodb';
import { initializeIndexes } from '../indexes.js';

export const migrationId = '001-bootstrap';

export async function up(db: Db): Promise<void> {
  await initializeIndexes(db);
}
