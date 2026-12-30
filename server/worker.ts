import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { createClient } from 'redis';
import { config } from './lib/env.js';
import { connectDatabase, closeDatabase } from './db/client.js';
import { processDueRounds } from './services/gameService.js';

if (!config.REDIS_URL) throw new Error('REDIS_URL is required to run the scheduled game worker.');
await connectDatabase();
const redis = createClient({ url: config.REDIS_URL });
redis.on('error', (error) => console.error('Redis connection error', error));
await redis.connect();

const lockKey = 'lottery:round-scheduler:lock';
const lockScript = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

async function tick(): Promise<void> {
  const token = randomUUID();
  const acquired = await redis.set(lockKey, token, { NX: true, PX: 120000 });
  if (!acquired) return;
  try {
    await processDueRounds();
  } catch (error) {
    console.error('Scheduled round processing failed', error);
  } finally {
    await redis.eval(lockScript, { keys: [lockKey], arguments: [token] });
  }
}

console.info('Round scheduler worker started.');
await tick();
const timer = setInterval(() => {
  void tick().catch((error: unknown) => console.error('Round scheduler tick failed', error));
}, 15000);

async function shutdown(): Promise<void> {
  clearInterval(timer);
  await redis.quit();
  await closeDatabase();
  process.exit(0);
}
process.once('SIGINT', () => { void shutdown(); });
process.once('SIGTERM', () => { void shutdown(); });
