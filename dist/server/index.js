import 'dotenv/config';
import { createServer } from 'node:http';
import express from 'express';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bot, InlineKeyboard, webhookCallback } from 'grammy';
import { app, setTelegramWebhookHandler } from './app.js';
import { connectDatabase, closeDatabase } from './db/client.js';
import { config } from './lib/env.js';
if (config.NODE_ENV === 'production' && (!config.TELEGRAM_BOT_TOKEN || !config.TELEGRAM_MINI_APP_URL || !config.TELEGRAM_WEBHOOK_URL || !config.TELEGRAM_WEBHOOK_SECRET)) {
    throw new Error('Production requires TELEGRAM_BOT_TOKEN, TELEGRAM_MINI_APP_URL, TELEGRAM_WEBHOOK_URL, and TELEGRAM_WEBHOOK_SECRET.');
}
await connectDatabase();
const bot = config.TELEGRAM_BOT_TOKEN ? new Bot(config.TELEGRAM_BOT_TOKEN) : undefined;
let pollingBot = false;
if (bot) {
    bot.command('start', async (ctx) => {
        const url = config.TELEGRAM_MINI_APP_URL;
        if (!url) {
            await ctx.reply('The game app is not configured yet.');
            return;
        }
        await ctx.reply('Welcome. Open the Mini App to view games and your wallet.', {
            reply_markup: new InlineKeyboard().webApp('Open Mini App', url)
        });
    });
    bot.catch((error) => console.error('Telegram bot update failed', error));
    if (config.TELEGRAM_WEBHOOK_URL) {
        if (!config.TELEGRAM_WEBHOOK_SECRET)
            throw new Error('TELEGRAM_WEBHOOK_SECRET is required when configuring the Telegram webhook.');
        await bot.api.setWebhook(config.TELEGRAM_WEBHOOK_URL, { secret_token: config.TELEGRAM_WEBHOOK_SECRET });
        setTelegramWebhookHandler(webhookCallback(bot, 'express'));
    }
    else if (config.NODE_ENV !== 'production') {
        pollingBot = true;
        void bot.start().catch((error) => console.error('Telegram polling bot failed', error));
    }
}
const webDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../web');
app.use(express.static(webDirectory, { index: false, maxAge: config.NODE_ENV === 'production' ? '1h' : 0 }));
app.get('*', (_req, res) => res.sendFile(resolve(webDirectory, 'index.html')));
const server = createServer(app);
server.listen(config.PORT, '0.0.0.0', () => {
    console.info(`Lottery Mini App server listening on 0.0.0.0:${config.PORT}`);
});
async function shutdown() {
    if (bot && pollingBot)
        bot.stop();
    server.close(async () => {
        await closeDatabase();
        process.exit(0);
    });
}
process.once('SIGINT', () => { void shutdown(); });
process.once('SIGTERM', () => { void shutdown(); });
