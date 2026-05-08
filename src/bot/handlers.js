'use strict';

const state               = require('../state');
const { createAccounts }  = require('./creator');
const { MAIN, mailServiceKb, EXPORT_KB } = require('./keyboards');

const esc = str => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function send(bot, chatId, text, opts = {}) {
    try { return await bot.sendMessage(chatId, text, opts); } catch (e) { console.error('[BOT] send:', e.message); }
}

// ── Lệnh /start ────────────────────────────────────────────────────────────────
function onStart(bot) {
    bot.onText(/\/start/, async msg => {
        const name = esc(msg.from.first_name || 'bạn');
        await send(bot, msg.chat.id,
            `👋 Xin chào <b>${name}</b>!\n\n🤖 <b>GPT VLJ Creator Bot</b>\n\nTự động tạo tài khoản ChatGPT không cần Python.\nChọn hành động bên dưới:`,
            { parse_mode: 'HTML', ...MAIN }
        );
    });
}

// ── Xử lý tin nhắn bàn phím ────────────────────────────────────────────────────
function onMessage(bot) {
    bot.on('message', async msg => {
        const chatId = msg.chat.id;
        const text   = msg.text || '';
        if (text.startsWith('/')) return;

        // Nút tạo VLJ
        const m = text.match(/^[🚀🔥⚡💎] Tạo (\d+) VLJ$/);
        if (m) {
            const count = parseInt(m[1]);
            return send(bot, chatId,
                `🔧 <b>Tạo ${count} VLJ</b>\n\nChọn email service:`,
                { parse_mode: 'HTML', ...mailServiceKb(count) }
            );
        }

        switch (text) {
            case '📊 Trạng thái': {
                const s      = state;
                const status = s.isRunning ? '🟢 Đang chạy' : '🔴 Dừng';
                const logs   = s.getLogs(Math.max(0, s.logs.length - 5)).map(l => `• ${esc(l)}`).join('\n') || '(chưa có log)';
                return send(bot, chatId,
                    `📊 <b>Trạng thái</b>\n\n` +
                    `${status}\n✅ OK: <b>${s.successCount}</b>  ❌ Lỗi: <b>${s.failCount}</b>\n💾 Đã lưu: <b>${s.accounts.length} acc</b>\n📌 ${esc(s.currentAction)}\n\n<code>${logs}</code>`,
                    { parse_mode: 'HTML', ...MAIN }
                );
            }

            case '📋 Tài khoản':
                if (state.accounts.length === 0)
                    return send(bot, chatId, '📭 Chưa có tài khoản nào.', MAIN);
                return send(bot, chatId,
                    `💾 Có <b>${state.accounts.length}</b> tài khoản. Chọn định dạng:`,
                    { parse_mode: 'HTML', ...EXPORT_KB }
                );

            case '⛔ Dừng':
                if (!state.isRunning)
                    return send(bot, chatId, '⚠️ Không có tiến trình đang chạy.', MAIN);
                state.stopRequested = true;
                state.addLog('Nhận lệnh dừng từ Telegram.');
                return send(bot, chatId, '⛔ Đã gửi tín hiệu dừng. Chờ job hiện tại kết thúc.', MAIN);

            case 'ℹ️ Hướng dẫn':
                return send(bot, chatId,
                    `ℹ️ <b>Hướng dẫn</b>\n\n` +
                    `🚀🔥⚡💎 <b>Tạo VLJ</b>\n   Chọn số lượng → chọn email service → bot tự chạy\n   Kết quả gửi ngay khi từng acc xong\n\n` +
                    `📊 <b>Trạng thái</b> — Xem tiến trình realtime\n\n` +
                    `📋 <b>Tài khoản</b> — Xuất file JSON / TXT / Token\n\n` +
                    `⛔ <b>Dừng</b> — Dừng job đang chạy\n\n` +
                    `📧 <b>Email services:</b>\n` +
                    `   • Emailnator — Gmail, ít bị block nhất\n` +
                    `   • MailGW — domain mới, mặc định\n` +
                    `   • Mail.tm — miễn phí, dự phòng\n\n` +
                    `⚙️ <b>Biến môi trường tuỳ chọn:</b>\n` +
                    `   <code>GPT_PROXY=http://ip:port</code> — nếu IP bị giới hạn`,
                    { parse_mode: 'HTML', ...MAIN }
                );
        }
    });
}

// ── Xử lý callback inline ──────────────────────────────────────────────────────
function onCallback(bot) {
    bot.on('callback_query', async query => {
        const chatId = query.message.chat.id;
        const msgId  = query.message.message_id;
        const data   = query.data;
        await bot.answerCallbackQuery(query.id);

        // Huỷ
        if (data === 'cancel') {
            try { await bot.editMessageText('❌ Đã huỷ.', { chat_id: chatId, message_id: msgId }); } catch {}
            return;
        }

        // Tạo tài khoản: create_{count}_{service}
        const createM = data.match(/^create_(\d+)_(\w+)$/);
        if (createM) {
            const count   = parseInt(createM[1]);
            const svcType = createM[2];
            try { await bot.editMessageText(`⏳ Đang khởi động tạo <b>${count}</b> VLJ...`, { chat_id: chatId, message_id: msgId, parse_mode: 'HTML' }); } catch {}
            return createAccounts(bot, chatId, count, svcType);
        }

        // Xuất tài khoản: export_{format}
        const exportM = data.match(/^export_(\w+)$/);
        if (exportM) {
            const fmt  = exportM[1];
            const accs = state.accounts;
            if (!accs.length) {
                try { await bot.editMessageText('📭 Không có tài khoản.', { chat_id: chatId, message_id: msgId }); } catch {}
                return;
            }
            try { await bot.editMessageText(`📤 Đang chuẩn bị <b>${accs.length}</b> tài khoản...`, { chat_id: chatId, message_id: msgId, parse_mode: 'HTML' }); } catch {}

            let content = '', filename = `vlj_${Date.now()}.txt`;
            if (fmt === 'json') {
                content  = JSON.stringify(accs, null, 2);
                filename = `vlj_${Date.now()}.json`;
            } else if (fmt === 'txt') {
                content = accs.map(a => [a.email, a.password, a.accessToken, a.refreshToken, a.sessionToken].filter(Boolean).join('|')).join('\n');
            } else if (fmt === 'access') {
                content  = accs.map(a => a.accessToken).filter(Boolean).join('\n');
                filename = `access_tokens_${Date.now()}.txt`;
            } else if (fmt === 'refresh') {
                content  = accs.map(a => a.refreshToken).filter(Boolean).join('\n');
                filename = `refresh_tokens_${Date.now()}.txt`;
            }

            await bot.sendDocument(chatId,
                Buffer.from(content, 'utf8'),
                { caption: `✅ ${accs.length} tài khoản — ${fmt}`, ...MAIN },
                { filename, contentType: 'text/plain' }
            );
        }
    });
}

function registerHandlers(bot) {
    onStart(bot);
    onMessage(bot);
    onCallback(bot);
    bot.on('polling_error', err => console.error('[BOT] polling:', err.message));
}

module.exports = { registerHandlers };
