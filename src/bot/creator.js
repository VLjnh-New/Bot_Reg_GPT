'use strict';

const cfg                    = require('../config');
const state                  = require('../state');
const { RegistrationEngine } = require('../engine');
const { getMailService }     = require('../mail/index');
const { MAIN }               = require('./keyboards');

const esc = str => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function send(bot, chatId, text, opts = {}) {
    try { return await bot.sendMessage(chatId, text, opts); } catch (e) { console.error('[BOT] send:', e.message); }
}

async function edit(bot, chatId, msgId, text, opts = {}) {
    try { return await bot.editMessageText(text, { chat_id: chatId, message_id: msgId, ...opts }); } catch {}
}

/**
 * Chạy tạo tài khoản VLJ.
 * @param {object} bot      — TelegramBot instance
 * @param {number} chatId
 * @param {number} count    — Số tài khoản
 * @param {string} mailType — 'mailgw' | 'mailtm' | 'emailnator'
 */
async function createAccounts(bot, chatId, count, mailType) {
    if (state.isRunning) {
        return send(bot, chatId, '⚠️ Đang có tiến trình chạy! Nhấn <b>⛔ Dừng</b> trước.', { parse_mode: 'HTML', ...MAIN });
    }

    const { service: testSvc, label } = getMailService(mailType);
    try { await testSvc.testConnection(); }
    catch (e) { return send(bot, chatId, `❌ Email service lỗi: <code>${esc(e.message)}</code>`, { parse_mode: 'HTML', ...MAIN }); }

    const proxyUrl = cfg.proxy || null;
    state.reset(count);

    const infoMsg = await send(bot, chatId,
        `🚀 <b>Bắt đầu tạo ${count} VLJ</b>\n📧 Email: <b>${esc(label)}</b>${proxyUrl ? '\n🌐 Proxy: ' + esc(proxyUrl) : ''}\n\n⏳ Đang khởi động...`,
        { parse_mode: 'HTML' }
    );

    let logPtr = 0;
    const timer = setInterval(async () => {
        if (!state.isRunning) { clearInterval(timer); return; }
        const newLogs = state.getLogs(logPtr);
        logPtr += newLogs.length;
        if (!newLogs.length) return;
        const preview = newLogs.slice(-4).map(l => `• ${esc(l)}`).join('\n');
        await edit(bot, chatId, infoMsg?.message_id,
            `🚀 <b>Đang tạo ${count} VLJ...</b>\n✅ OK: ${state.successCount}  ❌ Lỗi: ${state.failCount}\n\n<code>${preview}</code>`,
            { parse_mode: 'HTML' }
        );
    }, 6000);

    (async () => {
        for (let i = 0; i < count; i++) {
            if (state.stopRequested) break;
            state.currentAction = `Đang tạo ${i + 1}/${count}`;
            const { service } = getMailService(mailType);
            const engine = new RegistrationEngine({
                mailService: service,
                proxyUrl,
                logger:  msg => state.addLog(msg),
                taskId: `T${i + 1}`,
            });
            try {
                const r = await engine.run();
                if (r.success) {
                    state.successCount++;
                    state.addAccount({ email: r.email, password: r.password, accessToken: r.accessToken, refreshToken: r.refreshToken, idToken: r.idToken, sessionToken: r.sessionToken, deviceId: r.deviceId, accountId: r.accountId, workspaceId: r.workspaceId });
                    state.addLog(`[T${i+1}] ✓ ${r.email}`);
                    await send(bot, chatId,
                        `✅ <b>Tài khoản ${state.successCount}/${count}</b>\n` +
                        `📧 <code>${esc(r.email)}</code>\n` +
                        `🔐 <code>${esc(r.password)}</code>\n` +
                        (r.accessToken ? `🔑 Access:\n<code>${esc(r.accessToken.slice(0, 60))}...</code>` : ''),
                        { parse_mode: 'HTML' }
                    );
                } else {
                    state.failCount++;
                    state.addLog(`[T${i+1}] ✗ ${r.error}`);
                }
            } catch (e) {
                state.failCount++;
                state.addLog(`[T${i+1}] ✗ EXCEPTION: ${e.message}`);
            }
        }
    })().catch(e => state.addLog(`[Fatal] ${e.message}`)).finally(async () => {
        clearInterval(timer);
        state.finish();
        await send(bot, chatId,
            `🏁 <b>Hoàn thành!</b>\n\n✅ Thành công: <b>${state.successCount}</b>\n❌ Thất bại: <b>${state.failCount}</b>\n📊 Tổng: <b>${count}</b>` +
            (state.accounts.length ? '\n\n👇 Nhấn <b>📋 Tài khoản</b> để xuất danh sách.' : ''),
            { parse_mode: 'HTML', ...MAIN }
        );
    });
}

module.exports = { createAccounts };
