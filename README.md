# 🤖 GPT VLJ Creator Bot

Telegram bot tự động tạo tài khoản ChatGPT — **thuần Node.js**, không cần Python.  
Chạy được trên **Termux** (Android), Linux, macOS, Windows (WSL).

---

## ✨ Tính năng

- Tạo 1 / 3 / 5 / 10 tài khoản chỉ 1 nút bấm
- 3 email service: Emailnator (Gmail), MailGW, Mail.tm
- Gửi từng tài khoản ngay khi đăng ký xong
- Xuất file JSON / TXT / Access Token / Refresh Token
- Xem trạng thái realtime
- Hỗ trợ proxy

---

## 📁 Cấu trúc

```
├── bot.js              # Entry point
├── package.json
├── README.md
└── src/
    ├── engine.js       # Engine đăng ký (curl, không Python)
    ├── state.js        # Trạng thái toàn cục
    ├── sentinel.js     # Tạo sentinel token
    ├── oauth.js        # OAuth PKCE flow
    ├── http.js         # HTTP session thuần Node.js
    ├── mail/
    │   ├── index.js    # Mail factory
    │   ├── mailgw.js   # mail.gw service
    │   ├── emailnator.js
    │   └── mailtm.js
    └── bot/
        ├── keyboards.js  # Định nghĩa bàn phím
        ├── creator.js    # Logic tạo tài khoản
        └── handlers.js   # Xử lý tin nhắn & callback
```

---

## 🚀 Cài đặt trên Termux

```bash
# 1. Cài các gói cần thiết
pkg update && pkg install -y nodejs curl git

# 2. Clone repo
git clone <repo-url>
cd gpt-vlj-bot

# 3. Cài dependencies
npm install

# 4. Đặt token bot (lấy từ @BotFather)
export TELEGRAM_BOT_TOKEN="your_token_here"

# 5. (Tuỳ chọn) Proxy nếu IP bị rate limit
export GPT_PROXY="http://ip:port"

# 6. Chạy bot
node bot.js
```

### Chạy nền trên Termux (không tắt khi đóng app)

```bash
# Dùng nohup
nohup node bot.js > bot.log 2>&1 &

# Xem log
tail -f bot.log

# Dừng bot
pkill -f "node bot.js"
```

---

## 🖥️ Cài đặt trên Linux / VPS

```bash
pkg update (hoặc apt update && apt install -y nodejs npm curl)
git clone <repo-url> && cd gpt-vlj-bot
npm install
TELEGRAM_BOT_TOKEN="token" node bot.js

# Dùng PM2 để chạy ổn định
npm install -g pm2
TELEGRAM_BOT_TOKEN="token" pm2 start bot.js --name vlj-bot
pm2 save && pm2 startup
```

---

## ⚙️ Biến môi trường

| Biến | Bắt buộc | Mô tả |
|------|----------|-------|
| `TELEGRAM_BOT_TOKEN` | ✅ | Token từ @BotFather |
| `GPT_PROXY` | ❌ | Proxy URL `http://ip:port` |

---

## 📖 Hướng dẫn sử dụng

| Nút | Chức năng |
|-----|-----------|
| 🚀 Tạo 1 VLJ | Tạo 1 tài khoản |
| 🔥 Tạo 3 VLJ | Tạo 3 tài khoản |
| ⚡ Tạo 5 VLJ | Tạo 5 tài khoản |
| 💎 Tạo 10 VLJ | Tạo 10 tài khoản |
| 📊 Trạng thái | Xem tiến trình & log |
| 📋 Tài khoản | Xuất danh sách |
| ⛔ Dừng | Dừng job đang chạy |

### Quy trình tạo tài khoản

1. Nhấn nút **Tạo X VLJ**
2. Chọn **email service**
3. Bot tự chạy, gửi kết quả từng acc khi xong
4. Nhấn **📋 Tài khoản** để xuất toàn bộ

---

## 📧 Email Services

| Service | Mô tả | Khuyến nghị |
|---------|-------|-------------|
| **Emailnator** | Địa chỉ Gmail, ít bị OpenAI block nhất | ⭐ Tốt nhất |
| **MailGW** | Domain mới, ít bị block | ✅ Mặc định |
| **Mail.tm** | Miễn phí, dự phòng khi 2 cái trên lỗi | 🆗 Dự phòng |

---

## 🔧 Yêu cầu

- **Node.js** >= 18
- **curl** (có sẵn trên Linux/macOS, cài qua `pkg install curl` trên Termux)
- Không cần Python

---

## ⚠️ Lưu ý

- Nếu IP bị rate limit (lỗi 429), thêm `GPT_PROXY`
- Emailnator hoạt động tốt nhất, dùng Gmail không bị OpenAI block
- Bot lưu tài khoản trong RAM — tắt bot là mất dữ liệu, hãy xuất file trước
