'use strict';

const MAIN = {
    reply_markup: {
        keyboard: [
            [{ text: '🚀 Tạo 1 VLJ' },  { text: '🔥 Tạo 3 VLJ' }],
            [{ text: '⚡ Tạo 5 VLJ' },  { text: '💎 Tạo 10 VLJ' }],
            [{ text: '📊 Trạng thái' },  { text: '📋 Tài khoản' }],
            [{ text: '⛔ Dừng' },         { text: 'ℹ️ Hướng dẫn' }],
        ],
        resize_keyboard: true,
        persistent: true,
    },
};

function mailServiceKb(count) {
    return {
        reply_markup: {
            inline_keyboard: [
                [{ text: '📧 Emailnator (Gmail — tốt nhất)', callback_data: `create_${count}_emailnator` }],
                [{ text: '📨 MailGW (mặc định)',             callback_data: `create_${count}_mailgw`     }],
                [{ text: '📩 Mail.tm (dự phòng)',            callback_data: `create_${count}_mailtm`     }],
                [{ text: '❌ Huỷ',                           callback_data: 'cancel'                     }],
            ],
        },
    };
}

const EXPORT_KB = {
    reply_markup: {
        inline_keyboard: [
            [{ text: '📄 JSON',            callback_data: 'export_json'    }, { text: '📝 TXT (pipe)',       callback_data: 'export_txt'     }],
            [{ text: '🔑 Access Tokens',   callback_data: 'export_access'  }, { text: '🔄 Refresh Tokens',  callback_data: 'export_refresh'  }],
            [{ text: '❌ Huỷ',             callback_data: 'cancel'          }],
        ],
    },
};

module.exports = { MAIN, mailServiceKb, EXPORT_KB };
