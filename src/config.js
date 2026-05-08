'use strict';

const fs   = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, '..', 'config.json');

function load() {
    try {
        const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
        return JSON.parse(raw);
    } catch (e) {
        console.error('[CONFIG] Không đọc được config.json:', e.message);
        process.exit(1);
    }
}

const cfg = load();

module.exports = {
    token:          cfg.telegram?.token        || '',
    proxy:          cfg.proxy                  || process.env.GPT_PROXY || '',
    defaultMail:    cfg.mail?.default_service  || 'mailgw',
    otpTimeout:     cfg.mail?.otp_timeout      || 120,
    maxAccPerRun:   cfg.limits?.max_accounts_per_run || 10,
    maxLogLines:    cfg.limits?.max_log_lines   || 2000,
};
