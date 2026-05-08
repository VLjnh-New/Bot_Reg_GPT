'use strict';

const axios = require('axios');

const BASE    = 'https://www.emailnator.com';
const TIMEOUT = 20_000;
const OTP_RE  = /(?<!\d)(\d{6})(?!\d)/;
const UA      = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36';

async function getSession() {
    const res = await axios.get(BASE, {
        timeout: TIMEOUT,
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' },
        maxRedirects: 5,
    });
    let xsrfRaw = '', session = '';
    for (const cookie of res.headers['set-cookie'] || []) {
        const kv = cookie.split(';')[0];
        const eq = kv.indexOf('=');
        if (eq === -1) continue;
        const name = kv.slice(0, eq).trim(), val = kv.slice(eq + 1).trim();
        if (name === 'XSRF-TOKEN')           xsrfRaw = val;
        else if (name === 'gmailnator_session') session = val;
    }
    if (!xsrfRaw || !session) throw new Error('Emailnator: không lấy được session');
    return { xsrfRaw, xsrfDecoded: decodeURIComponent(xsrfRaw), session };
}

function buildClient(sess) {
    return axios.create({
        baseURL: BASE, timeout: TIMEOUT,
        headers: {
            'User-Agent': UA,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/plain, */*',
            'Accept-Language': 'en-US,en;q=0.9',
            Referer: BASE + '/', Origin: BASE,
            'X-XSRF-TOKEN': sess.xsrfDecoded,
            Cookie: `XSRF-TOKEN=${sess.xsrfRaw}; gmailnator_session=${sess.session}`,
        },
    });
}

class EmailnatorService {
    constructor() { this._inboxes = new Map(); }

    async testConnection() { await getSession(); return true; }

    async createEmail() {
        const sess = await getSession();
        const http = buildClient(sess);
        const { data } = await http.post('/generate-email', { email: ['dotGmail', 'plusGmail'] });
        const email = (data.email || [])[0];
        if (!email) throw new Error('Emailnator: không lấy được địa chỉ email');
        this._inboxes.set(email, { sess });
        const params = new URLSearchParams({ xsrf: sess.xsrfRaw, session: sess.session });
        return { email, mailToken: 'emailnator:' + params.toString() };
    }

    async getVerificationCode(email, { timeout = 120 } = {}) {
        const inbox = this._inboxes.get(email);
        if (!inbox) throw new Error(`Emailnator: không có inbox cho ${email}`);
        const http     = buildClient(inbox.sess);
        const seen     = new Set();
        const deadline = Date.now() + timeout * 1000;

        while (Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 4000));
            try {
                const { data } = await http.post('/message-list', { email });
                const msgs = (data.messageData || []).filter(m => m.messageID !== 'ADSVPN');
                for (const msg of msgs) {
                    if (seen.has(msg.messageID)) continue;
                    const from = (msg.from || '').toLowerCase(), subj = (msg.subject || '').toLowerCase();
                    if (!from.includes('openai') && !subj.includes('openai')) continue;
                    seen.add(msg.messageID);
                    let m = OTP_RE.exec(msg.subject || '');
                    if (m) return m[1];
                    const full = await http.post('/message-list', { email, messageID: msg.messageID });
                    const body = typeof full.data === 'string' ? full.data : JSON.stringify(full.data);
                    m = OTP_RE.exec(body.replace(/<[^>]+>/g, ' '));
                    if (m) return m[1];
                }
            } catch {}
        }
        return null;
    }
}

module.exports = { EmailnatorService };
