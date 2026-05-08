'use strict';

const TelegramBot          = require('node-telegram-bot-api');
const cfg                  = require('./src/config');
const { registerHandlers } = require('./src/bot/handlers');

if (!cfg.token || cfg.token === 'YOUR_BOT_TOKEN_HERE') {
    console.error('[BOT] Chưa đặt token — mở config.json và điền token vào trường "telegram.token"');
    process.exit(1);
}

const bot = new TelegramBot(cfg.token, { polling: true });
registerHandlers(bot);

console.log('[BOT] ✅ GPT VLJ Creator Bot đang chạy...');
