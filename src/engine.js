'use strict';

const crypto               = require('crypto');
const fs                   = require('fs');
const os                   = require('os');
const path                 = require('path');
const { execFile, spawn }  = require('child_process');
const { HttpSession }      = require('./http');
const { generateRequirementsToken, USER_AGENT } = require('./sentinel');
const { buildAuthUrl, exchangeCode }            = require('./oauth');

const sleep = ms => new Promise(r => setTimeout(r, ms));
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// ── Tên ngẫu nhiên & thông tin người dùng ─────────────────────────────────────
const NAMES   = ['James','John','Robert','Michael','William','David','Richard','Joseph','Thomas','Charles','Emma','Olivia','Ava','Isabella','Sophia','Mia','Charlotte','Amelia','Harper','Evelyn','Alex','Jordan','Taylor','Morgan','Casey','Riley','Jamie','Avery','Quinn','Skyler','Liam','Noah','Ethan','Lucas','Mason','Oliver','Elijah','Aiden','Henry','Sebastian'];
const SPECIAL = '!@#$%^&*_-+=';
const CHARSET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' + SPECIAL;

function genPassword(len = 12) {
    len = Math.max(8, len);
    const chars = [
        pick('abcdefghijklmnopqrstuvwxyz'),
        pick('ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
        pick('0123456789'),
        pick(SPECIAL),
    ];
    while (chars.length < len) chars.push(pick(CHARSET));
    for (let i = chars.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
}

function genUserInfo() {
    const name  = pick(NAMES);
    const yr    = new Date().getFullYear();
    const year  = yr - 18 - Math.floor(Math.random() * 27);
    const month = 1 + Math.floor(Math.random() * 12);
    const maxD  = [1,3,5,7,8,10,12].includes(month) ? 31 : month === 2 ? 28 : 30;
    const day   = 1 + Math.floor(Math.random() * maxD);
    return { name, birthdate: `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}` };
}

function tryJson(raw) {
    try { return typeof raw === 'string' ? JSON.parse(raw) : {}; } catch { return {}; }
}

// ── API endpoints ─────────────────────────────────────────────────────────────
const EP = {
    sentinel:        'https://sentinel.openai.com/backend-api/sentinel/req',
    signup:          'https://auth.openai.com/api/accounts/authorize/continue',
    register:        'https://auth.openai.com/api/accounts/user/register',
    password_verify: 'https://auth.openai.com/api/accounts/password/verify',
    send_otp:        'https://auth.openai.com/api/accounts/email-otp/send',
    validate_otp:    'https://auth.openai.com/api/accounts/email-otp/validate',
    create_account:  'https://auth.openai.com/api/accounts/create_account',
    select_workspace:'https://auth.openai.com/api/accounts/workspace/select',
};

const PAGE = {
    EMAIL_OTP:    'email_otp_verification',
    PASSWORD_REG: 'create_account_password',
    LOGIN_PWD:    'login_password',
};

// ── Registration Engine ───────────────────────────────────────────────────────
class RegistrationEngine {
    constructor({ mailService, proxyUrl = null, logger = null, taskId = null }) {
        this.mailService = mailService;
        this.proxyUrl    = proxyUrl;
        this._log        = msg => { const l = `[${new Date().toLocaleTimeString('vi-VN', { hour12: false })}][${this.taskId}] ${msg}`; this._logs.push(l); try { logger && logger(l); } catch {} };
        this.taskId      = taskId || crypto.randomUUID().slice(0, 8);
        this._logs       = [];
        this.email       = null;
        this.password    = null;
        this.deviceId    = null;
        this.session     = null;
        this.oauthCtx    = null;
        this._jar        = path.join(os.tmpdir(), `vlj_jar_${crypto.randomUUID()}.txt`);
    }

    // ── curl wrapper (bypass Cloudflare TLS fingerprinting) ─────────────────
    _curl(url, opts = {}) {
        return new Promise(resolve => {
            const { method = 'GET', data = null, headers = {}, followRedirects = true, maxTime = 35 } = opts;
            const args = ['-s', '--max-time', String(maxTime), '-D', '-', '-c', this._jar, '-b', this._jar];
            if (!followRedirects) args.push('--max-redirs', '0'); else args.push('-L');
            if (this.proxyUrl) args.push('--proxy', this.proxyUrl);
            args.push(
                '-H', `User-Agent: ${USER_AGENT}`,
                '-H', 'Accept: application/json, text/html,*/*;q=0.9',
                '-H', 'Accept-Language: en-US,en;q=0.9',
                '-H', 'Sec-Fetch-Dest: empty',
                '-H', 'Sec-Fetch-Mode: cors',
                '-H', 'Sec-Fetch-Site: same-origin',
            );
            for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
            if (method === 'POST' || data !== null) {
                args.push('-X', 'POST');
                if (data !== null) { args.push('-H', 'Content-Type: application/json', '--data-raw', data); }
            }
            args.push(url);

            execFile('curl', args, { maxBuffer: 8 * 1024 * 1024, timeout: (maxTime + 5) * 1000 }, (err, stdout) => {
                if (err && !stdout) { resolve({ status: 0, body: '', headers: {}, error: err.message }); return; }
                const allStatuses = [...(stdout || '').matchAll(/HTTP\/[\d.]+ (\d+)/g)];
                const status = allStatuses.length ? parseInt(allStatuses[allStatuses.length - 1][1]) : 0;
                const split  = (stdout || '').lastIndexOf('\r\n\r\n');
                const body   = split >= 0 ? stdout.slice(split + 4).trim() : '';
                const hSec   = split >= 0 ? stdout.slice(0, split) : '';
                const respH  = {};
                const lastBlock = hSec.split(/\r\nHTTP\/[\d.]+ \d+[^\r\n]*/g).pop() || '';
                for (const line of lastBlock.split(/\r\n/)) {
                    const ci = line.indexOf(':');
                    if (ci > 0) respH[line.slice(0, ci).trim().toLowerCase()] = line.slice(ci + 1).trim();
                }
                resolve({ status, body, headers: respH });
            });
        });
    }

    _curlNav(url, referer = null) {
        return new Promise(resolve => {
            const args = ['-sL', '--max-time', '25', '--output', '/dev/null', '-D', '-',
                '-c', this._jar, '-b', this._jar,
                '-H', `User-Agent: ${USER_AGENT}`,
                '-H', 'Accept: text/html,application/xhtml+xml,*/*;q=0.8',
                '-H', 'Accept-Language: en-US,en;q=0.9',
                '-H', 'Sec-Fetch-Dest: document',
                '-H', 'Sec-Fetch-Mode: navigate',
                '-H', 'Sec-Fetch-Site: none',
                '--write-out', '\n===STATUS:%{http_code}===',
            ];
            if (referer) args.splice(-2, 0, '-H', `Referer: ${referer}`, '-H', 'Sec-Fetch-Site: same-origin');
            if (this.proxyUrl) args.unshift('--proxy', this.proxyUrl);
            args.push(url);
            execFile('curl', args, { maxBuffer: 4 * 1024 * 1024, timeout: 30000 }, (err, stdout) => {
                const oaiDid = this._jarCookie('oai-did');
                if (oaiDid && this.session) {
                    this.session.cookies.set('oai-did', oaiDid, '.chatgpt.com', '/');
                    this.session.cookies.set('oai-did', oaiDid, 'openai.com', '/');
                }
                const m = (stdout || '').match(/===STATUS:(\d+)===/);
                resolve({ status: m ? parseInt(m[1]) : 0 });
            });
        });
    }

    _jarCookie(name) {
        try {
            for (const line of fs.readFileSync(this._jar, 'utf8').split('\n')) {
                if (line.startsWith('#') || !line.trim()) continue;
                const p = line.split('\t');
                if (p.length >= 7 && p[5] === name) return p[6].trim();
            }
        } catch {}
        return null;
    }

    _cleanup() { try { if (fs.existsSync(this._jar)) fs.unlinkSync(this._jar); } catch {} }

    // ── Bước 1: Kiểm tra IP ──────────────────────────────────────────────────
    async checkIp() {
        this.session = new HttpSession({ timeout: 35000 });
        try {
            const r = await this.session.get('https://cloudflare.com/cdn-cgi/trace', { timeout: 15000, headers: { Accept: 'text/plain' } });
            const m = /loc=([A-Z]+)/.exec(r.text);
            const loc = m ? m[1] : 'UNKNOWN';
            return { ok: !['CN','HK','MO','TW'].includes(loc), loc };
        } catch (e) { return { ok: false, loc: 'ERROR: ' + e.message }; }
    }

    // ── Bước 2: Lấy device ID qua OAuth + curl ───────────────────────────────
    async getDeviceId() {
        this.oauthCtx = buildAuthUrl('signup');
        for (let i = 1; i <= 3; i++) {
            try {
                this._log(`getDeviceId attempt ${i}...`);
                await this._curlNav(this.oauthCtx.authUrl);
                const did = this._jarCookie('oai-did') || crypto.randomUUID();
                await this._curlNav('https://auth.openai.com/create-account');
                this.deviceId = did;
                this._log(`Device ID: ${did}`);
                return did;
            } catch (e) {
                this._log(`getDeviceId lỗi ${i}: ${e.message}`);
                if (i < 3) { await sleep(i * 1500); this.oauthCtx = buildAuthUrl('signup'); }
            }
        }
        const fb = crypto.randomUUID();
        this.deviceId = fb;
        return fb;
    }

    // ── Bước 3: Sentinel token ────────────────────────────────────────────────
    async getSentinel(did, flow = 'authorize_continue') {
        try {
            const pow  = generateRequirementsToken(did, USER_AGENT);
            const r    = await this.session.post(EP.sentinel, {
                headers: { origin: 'https://sentinel.openai.com', referer: 'https://sentinel.openai.com/backend-api/sentinel/frame.html?sv=20260219f9f6', 'content-type': 'text/plain;charset=UTF-8' },
                data: JSON.stringify({ p: pow, id: did, flow }),
                allowRedirects: false,
            });
            if (r.status !== 200) { this._log(`Sentinel HTTP ${r.status}`); return null; }
            const tok = tryJson(r.text).token || null;
            if (tok) this._log('Sentinel OK');
            return tok;
        } catch (e) { this._log(`Sentinel lỗi: ${e.message}`); return null; }
    }

    // ── Bước 4: Submit email form (kiểm tra tài khoản) ───────────────────────
    async submitEmailForm(email, did, sen, max = 3) {
        let sentinel = sen;
        for (let i = 1; i <= max; i++) {
            try {
                const body = JSON.stringify({ username: { value: email, kind: 'email' }, screen_hint: 'signup' });
                const extraH = { accept: 'application/json', origin: 'https://auth.openai.com' };
                if (sentinel) extraH['openai-sentinel-token'] = JSON.stringify({ p: '', t: '', c: sentinel, id: did, flow: 'authorize_continue' });
                const r = await this._curl(EP.signup, {
                    method: 'POST', data: body, headers: extraH,
                    followRedirects: false,
                });
                this._log(`Email form HTTP ${r.status}`);
                if (r.status === 0)   { if (i < max) { await sleep(2000 * i); continue; } return { ok: false, error: 'curl failed' }; }
                if (r.status === 429 && i < max) { await sleep(Math.min(18000, 5000 * i)); continue; }
                if (r.status === 409 && i < max) { sentinel = await this.getSentinel(did); await sleep(2000 * i); continue; }
                if (r.status !== 200) return { ok: false, error: `HTTP ${r.status}` };
                const d       = tryJson(r.body);
                const page    = d?.page?.type || '';
                const isExist = page === PAGE.EMAIL_OTP;
                return { ok: true, page, isExist, data: d };
            } catch (e) {
                this._log(`Email form lỗi ${i}: ${e.message}`);
                if (i < max) { await sleep(2000 * i); continue; }
                return { ok: false, error: e.message };
            }
        }
        return { ok: false, error: 'max attempts' };
    }

    // ── Bước 5: Đăng ký mật khẩu ─────────────────────────────────────────────
    async registerPassword(email, password, did, sen, max = 3) {
        let sentinel = sen;
        for (let i = 1; i <= max; i++) {
            if (i > 1) sentinel = await this.getSentinel(did, 'authorize_continue');
            const info = genUserInfo();
            const body = JSON.stringify({ password, username: email, name: info.name, birthdate: info.birthdate });
            try {
                const extraH = { accept: 'application/json', origin: 'https://auth.openai.com' };
                if (sentinel && did) extraH['openai-sentinel-token'] = JSON.stringify({ p: '', t: '', c: sentinel, id: did, flow: 'authorize_continue' });
                const r = await this._curl(EP.register, {
                    method: 'POST', data: body, headers: extraH,
                    followRedirects: false,
                });
                this._log(`Register password HTTP ${r.status}`);
                if (r.status === 200 || ([301,302,303,307,308].includes(r.status) && !(r.headers['location'] || '').includes('/error')))
                    return { ok: true };
                if ([301,302,303,307,308].includes(r.status)) {
                    const loc = r.headers['location'] || '';
                    const m   = loc.match(/[?&]payload=([^&\s]+)/);
                    let err   = 'AuthApiFailure';
                    if (m) { try { err = JSON.parse(Buffer.from(decodeURIComponent(m[1]), 'base64').toString('utf8')).error_description || err; } catch {} }
                    if (i < max) { await sleep(2500 * i); continue; }
                    return { ok: false, error: err };
                }
                if (i < max) { await sleep(2000 * i); continue; }
                return { ok: false, error: tryJson(r.body)?.error?.message || `HTTP ${r.status}` };
            } catch (e) {
                if (i < max) { await sleep(2000 * i); continue; }
                return { ok: false, error: e.message };
            }
        }
        return { ok: false, error: 'max attempts' };
    }

    // ── Bước 6: Gửi OTP ──────────────────────────────────────────────────────
    async sendOtp() {
        try {
            const r = await this._curl(EP.send_otp, { headers: { accept: 'application/json' }, followRedirects: false });
            this._log(`Send OTP HTTP ${r.status}`);
            return r.status === 200 || [301,302,303,307,308].includes(r.status);
        } catch (e) { this._log(`Send OTP lỗi: ${e.message}`); return false; }
    }

    // ── Bước 7: Xác nhận OTP ─────────────────────────────────────────────────
    async validateOtp(code) {
        try {
            const r = await this._curl(EP.validate_otp, {
                method: 'POST', data: JSON.stringify({ code }),
                headers: { accept: 'application/json', origin: 'https://auth.openai.com' },
                followRedirects: false,
            });
            this._log(`Validate OTP HTTP ${r.status}`);
            if (r.status !== 200) return { ok: false };
            const d = tryJson(r.body);
            return { ok: true, workspaceId: d?.workspace_id || d?.default_workspace_id || null, continueUrl: d?.continue_url || null };
        } catch (e) { return { ok: false, error: e.message }; }
    }

    // ── Chờ OTP từ email ──────────────────────────────────────────────────────
    async _waitOtp(email, max = 3) {
        const tried = new Set();
        for (let i = 1; i <= max; i++) {
            this._log(`Chờ OTP (${i}/${max})...`);
            const code = await this.mailService.getVerificationCode(email, { timeout: 120 });
            if (!code) { this._log(`OTP attempt ${i}: không nhận được`); if (i < max) { await sleep(2000); continue; } return { ok: false }; }
            if (tried.has(code)) { this._log(`OTP ${code} trùng`); if (i < max) { await sleep(2000); continue; } return { ok: false }; }
            tried.add(code);
            this._log(`OTP nhận được: ${code}`);
            const v = await this.validateOtp(code);
            if (v.ok) return v;
            if (i < max) await sleep(2000);
        }
        return { ok: false };
    }

    // ── Bước 8: Tạo tài khoản ────────────────────────────────────────────────
    async createAccount() {
        try {
            await this._curlNav('https://auth.openai.com/about-you', 'https://auth.openai.com/email-verification');
            const info  = genUserInfo();
            const r     = await this._curl(EP.create_account, {
                method: 'POST', data: JSON.stringify(info),
                headers: { accept: 'application/json', origin: 'https://auth.openai.com' },
                followRedirects: false,
            });
            this._log(`Create account HTTP ${r.status}`);
            if (r.status !== 200) return { ok: false, error: tryJson(r.body)?.error?.message || `HTTP ${r.status}` };
            const d = tryJson(r.body);
            return {
                ok: true,
                workspaceId: d?.workspace_id || d?.default_workspace_id || (Array.isArray(d?.workspaces) ? d.workspaces[0]?.id : null) || null,
                accountId:   d?.account_id   || d?.chatgpt_account_id   || null,
                continueUrl: d?.continue_url || null,
            };
        } catch (e) { return { ok: false, error: e.message }; }
    }

    // ── Bước 9: Lấy token qua OAuth callback ─────────────────────────────────
    async _selectWorkspace(workspaceId) {
        try {
            const r = await this._curl(EP.select_workspace, {
                method: 'POST', data: JSON.stringify({ workspace_id: workspaceId }),
                headers: { accept: 'application/json', origin: 'https://auth.openai.com' },
                followRedirects: false,
            });
            const loc = r.headers['location'];
            if ([301,302,303,307,308].includes(r.status) && loc) return new URL(loc, EP.select_workspace).toString();
            return tryJson(r.body)?.continue_url || null;
        } catch (e) { this._log(`selectWorkspace lỗi: ${e.message}`); return null; }
    }

    async _followRedirects(startUrl) {
        const isCallback = url => {
            try {
                const u = new URL(url);
                return (u.pathname.includes('/auth/callback') || u.pathname.includes('/api/auth/callback/openai'))
                    && (u.searchParams.has('code') || u.searchParams.has('error'));
            } catch { return false; }
        };
        let current = startUrl;
        for (let i = 0; i < 14; i++) {
            if (isCallback(current)) return current;
            try {
                const r   = await this._curl(current, { followRedirects: false, maxTime: 22 });
                if (![301,302,303,307,308].includes(r.status)) break;
                const loc = r.headers['location'];
                if (!loc) break;
                const next = new URL(loc, current).toString();
                if (isCallback(next)) return next;
                current = next;
            } catch (e) { this._log(`Redirect lỗi: ${e.message}`); break; }
        }
        return null;
    }

    async _captureSession(accessToken = null) {
        try {
            const r = await this._curl('https://chatgpt.com/api/auth/session', {
                headers: { accept: 'application/json', origin: 'https://chatgpt.com' }, maxTime: 25,
            });
            if (r.status === 200) {
                const d = tryJson(r.body);
                return { sessionToken: d?.user?.sessionToken || null, accessToken: d?.accessToken || accessToken };
            }
        } catch {}
        return { sessionToken: null, accessToken };
    }

    async _completeTokens(result) {
        let startUrl = null;
        if (result.workspaceId) {
            this._log(`Chọn workspace: ${result.workspaceId}`);
            startUrl = await this._selectWorkspace(result.workspaceId);
        }
        startUrl = startUrl || this.oauthCtx?.authUrl;

        if (startUrl) {
            this._log('Đang theo redirect OAuth callback...');
            const cbUrl = await this._followRedirects(startUrl);
            if (cbUrl) {
                this._log('Đổi code lấy token...');
                try {
                    const toks = await exchangeCode({ callbackUrl: cbUrl, state: this.oauthCtx.state, codeVerifier: this.oauthCtx.codeVerifier });
                    result.accessToken  = toks.accessToken  || null;
                    result.refreshToken = toks.refreshToken || null;
                    result.idToken      = toks.idToken      || null;
                    result.accountId    = result.accountId  || toks.accountId || null;
                    this._log(`Token: access=${result.accessToken ? 'YES' : 'NO'}, refresh=${result.refreshToken ? 'YES' : 'NO'}`);
                } catch (e) { this._log(`Token exchange lỗi: ${e.message}`); }
            }
        }

        const { sessionToken, accessToken } = await this._captureSession(result.accessToken);
        if (sessionToken) result.sessionToken = sessionToken;
        if (accessToken && !result.accessToken) result.accessToken = accessToken;
        result.deviceId = this.deviceId;
        result.success  = !!(result.accessToken || result.sessionToken || result.refreshToken);
        this._log(`=== ${result.success ? 'THÀNH CÔNG' : 'THẤT BẠI'} === ${result.email}`);
        return result;
    }

    // ── Entry point ───────────────────────────────────────────────────────────
    async run() {
        const result = {
            success: false, email: null, password: null,
            accessToken: null, refreshToken: null, idToken: null,
            sessionToken: null, deviceId: null, accountId: null,
            workspaceId: null, error: null,
        };
        try {
            this.session = new HttpSession({ timeout: 35000 });

            // Bước 1: Kiểm tra IP
            this._log('Bước 1: Kiểm tra IP...');
            const ip = await this.checkIp();
            if (!ip.ok) { result.error = `IP bị block: ${ip.loc}`; return result; }
            this._log(`IP OK: ${ip.loc}`);

            // Bước 2: Tạo email
            this._log('Bước 2: Tạo email...');
            const einfo = await this.mailService.createEmail();
            this.email  = result.email = einfo.email;
            this._log(`Email: ${this.email}`);

            // Bước 3: Device ID
            this._log('Bước 3: Lấy device ID...');
            const did = await this.getDeviceId();

            // Bước 4: Sentinel token
            this._log('Bước 4: Lấy sentinel token...');
            const sen = await this.getSentinel(did);

            // Bước 5: Kiểm tra email
            this._log('Bước 5: Gửi email form...');
            const emailRes = await this.submitEmailForm(this.email, did, sen);
            if (!emailRes.ok) { result.error = `Email form: ${emailRes.error}`; return result; }

            if (emailRes.isExist) {
                result.error = 'Email đã tồn tại — thử email service khác';
                return result;
            }

            // Bước 6: Tạo mật khẩu
            this._log('Bước 6: Đăng ký mật khẩu...');
            this.password   = genPassword();
            result.password = this.password;
            const regRes    = await this.registerPassword(this.email, this.password, did, sen);
            if (!regRes.ok) { result.error = `Register password: ${regRes.error}`; return result; }

            // Bước 7: Gửi OTP
            this._log('Bước 7: Gửi OTP...');
            if (!await this.sendOtp()) { result.error = 'Gửi OTP thất bại'; return result; }

            // Bước 8: Chờ & xác nhận OTP
            const otp = await this._waitOtp(this.email);
            if (!otp.ok) { result.error = 'Xác nhận OTP thất bại'; return result; }
            if (otp.workspaceId) result.workspaceId = otp.workspaceId;

            // Bước 9: Tạo tài khoản
            this._log('Bước 9: Tạo tài khoản...');
            const accRes = await this.createAccount();
            if (!accRes.ok) { result.error = `Create account: ${accRes.error}`; return result; }
            if (accRes.workspaceId) result.workspaceId = accRes.workspaceId;
            if (accRes.accountId)   result.accountId   = accRes.accountId;

            // Bước 10: Lấy token
            this._log('Bước 10: Lấy OAuth token...');
            return await this._completeTokens(result);

        } catch (e) {
            this._log(`Lỗi nghiêm trọng: ${e.message}`);
            result.error = e.message;
            return result;
        } finally {
            this._cleanup();
        }
    }
}

module.exports = { RegistrationEngine };
