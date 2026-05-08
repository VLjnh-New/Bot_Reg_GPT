'use strict';

const cfg = require('./config');

const state = {
    isRunning:     false,
    stopRequested: false,
    successCount:  0,
    failCount:     0,
    currentAction: 'Chờ lệnh',
    logs:          [],
    maxLogs:       cfg.maxLogLines,
    accounts:      [],

    addLog(msg) {
        const ts   = new Date().toLocaleTimeString('vi-VN', { hour12: false });
        const line = `[${ts}] ${msg}`;
        this.logs.push(line);
        if (this.logs.length > this.maxLogs) this.logs.shift();
        console.log(line);
    },

    getLogs(from = 0) { return this.logs.slice(from); },

    addAccount(acc) {
        this.accounts.push({ ...acc, createdAt: new Date().toISOString() });
    },

    reset(count) {
        this.isRunning     = true;
        this.stopRequested = false;
        this.successCount  = 0;
        this.failCount     = 0;
        this.currentAction = `Mục tiêu: ${count} tài khoản`;
        this.logs          = [];
        this.accounts      = [];
    },

    finish() {
        this.isRunning     = false;
        this.currentAction = `Xong — ✅ ${this.successCount} / ❌ ${this.failCount}`;
    },
};

module.exports = state;
