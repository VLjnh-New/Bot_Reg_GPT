'use strict';

const axios  = require('axios');
const crypto = require('crypto');

const API     = 'https://api.mail.gw';
const TIMEOUT = 20_000;
const OTP_RE  = /(?<!\d)(\d{6})(?!\d)/;

const client = axios.create({
    baseURL: API, timeout: TIMEOUT,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
});

function rand(n = 12) {
    return crypto.randomBytes(n).toString('base64url').replace(/[-_]/g, '').slice(0, n).toLowerCase();
}

let _domains = null, _domainsAt = 0;
async function getDomains() {
    if (_domains && Date.now() - _domainsAt < 600_000) return _domains;
    const { data } = await client.get('/domains?page=1');
    const list = (data['hydra:member'] || data || []).filter(d => d.isActive !== false);
    if (!list.length) throw new Error('mail.gw: không lấy được domain');
    _domains   = list.map(d => d.domain);
    _domainsAt = Date.now();
    return _domains;
}

class MailGwService {
    constructor() { this._inboxes = new Map(); }

    async testConnection() { await getDomains(); return true; }

    async createEmail() {
        const domains  = await getDomains();
        const domain   = domains[Math.floor(Math.random() * domains.length)];
        const address  = `gpt${rand(10)}@${domain}`;
        const password = rand(16) + 'Aa1!';

        const [accRes, tokRes] = await Promise.all([
            client.post('/accounts', { address, password }),
            client.post('/token', { address, password }).catch(async () => {
                await new Promise(r => setTimeout(r, 800));
                return client.post('/token', { address, password });
            }),
        ]);

        const token = tokRes.data.token;
        this._inboxes.set(address, { token, accountId: accRes.data.id, seenIds: new Set() });
        return { email: address, mailToken: `mailgw:${token}` };
    }

    async getVerificationCode(email, { timeout = 120 } = {}) {
        const inbox = this._inboxes.get(email);
        if (!inbox) throw new Error(`MailGw: không có inbox cho ${email}`);
        const { token, seenIds } = inbox;
        const auth     = { Authorization: `Bearer ${token}` };
        const deadline = Date.now() + timeout * 1000;

        while (Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 4000));
            try {
                const { data } = await client.get('/messages?page=1', { headers: auth });
                for (const msg of data['hydra:member'] || []) {
                    if (seenIds.has(msg.id)) continue;
                    const from = (msg.from?.address || '').toLowerCase();
                    if (!from.includes('openai') && !(msg.subject || '').toLowerCase().includes('openai')) continue;
                    seenIds.add(msg.id);
                    let m = OTP_RE.exec(msg.subject || '');
                    if (m) return m[1];
                    const full = await client.get(`/messages/${msg.id}`, { headers: auth });
                    const body = (full.data.text || '') + ' ' + (full.data.html || '').replace(/<[^>]+>/g, ' ');
                    m = OTP_RE.exec(body);
                    if (m) return m[1];
                }
            } catch {}
        }
        return null;
    }
}

module.exports = { MailGwService };
