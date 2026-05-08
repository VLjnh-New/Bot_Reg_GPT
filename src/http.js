'use strict';

const https = require('https');
const http  = require('http');
const zlib  = require('zlib');
const { URL } = require('url');
const { USER_AGENT } = require('./sentinel');

const BASE_HEADERS = {
    'User-Agent':       USER_AGENT,
    'Accept':           'application/json',
    'Accept-Language':  'en-US,en;q=0.9',
    'Accept-Encoding':  'gzip, deflate, br',
    'Connection':       'keep-alive',
    'sec-ch-ua':        '"Google Chrome";v="145", "Chromium";v="145", "Not-A(Brand";v="24"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'Sec-Fetch-Dest':   'empty',
    'Sec-Fetch-Mode':   'cors',
    'Sec-Fetch-Site':   'same-site',
};

function decompress(buf, enc) {
    enc = (enc || '').toLowerCase();
    try {
        if (enc === 'gzip')    return zlib.gunzipSync(buf).toString('utf8');
        if (enc === 'deflate') return zlib.inflateSync(buf).toString('utf8');
        if (enc === 'br')      return zlib.brotliDecompressSync(buf).toString('utf8');
    } catch {}
    return buf.toString('utf8');
}

class CookieJar {
    constructor() { this._store = new Map(); }

    set(name, value, domain = '', path = '/') {
        this._store.set(`${name}@${domain}${path}`, { name, value, domain: domain.replace(/^\./, ''), path });
    }

    setCookies(headers, urlObj) {
        const list = Array.isArray(headers) ? headers : (headers ? [headers] : []);
        for (const h of list) {
            if (!h) continue;
            const parts = h.split(';');
            const [rawName, ...rest] = (parts[0] || '').split('=');
            const name  = rawName.trim();
            const value = rest.join('=').trim();
            if (!name) continue;
            let domain = urlObj.hostname, path = '/';
            for (let i = 1; i < parts.length; i++) {
                const a = parts[i].trim();
                if (/^domain=/i.test(a)) domain = a.slice(7).trim().replace(/^\./, '');
                if (/^path=/i.test(a))   path   = a.slice(5).trim();
            }
            this._store.set(`${name}@${domain}${path}`, { name, value, domain, path });
        }
    }

    get(name) {
        for (const [, c] of this._store) if (c.name === name) return c.value;
        return null;
    }

    header(urlObj) {
        const host = urlObj.hostname, path = urlObj.pathname || '/';
        const pairs = [];
        for (const [, c] of this._store) {
            const cd = (c.domain || '').replace(/^\./, '');
            if (cd && host !== cd && !host.endsWith('.' + cd)) continue;
            if (path !== c.path && !path.startsWith(c.path === '/' ? '/' : c.path + '/')) continue;
            pairs.push(`${c.name}=${c.value}`);
        }
        return pairs.join('; ');
    }
}

class HttpSession {
    constructor({ timeout = 35000 } = {}) {
        this.timeout = timeout;
        this.cookies = new CookieJar();
    }

    async request(method, urlStr, { headers: extra = {}, data = null, json = null, allowRedirects = true, maxRedirects = 12, timeout } = {}) {
        const ms = timeout || this.timeout;
        let body = null;
        const eh = { ...extra };
        if (json !== null && json !== undefined) {
            body = JSON.stringify(json);
            eh['Content-Type'] = eh['Content-Type'] || 'application/json';
        } else if (data !== null && data !== undefined) {
            body = typeof data === 'string' ? data : JSON.stringify(data);
        }

        let current = urlStr, redirects = 0, currentMethod = method;
        while (true) {
            const urlObj = new URL(current);
            const mod    = urlObj.protocol === 'https:' ? https : http;
            const cookie = this.cookies.header(urlObj);
            const reqH   = { ...BASE_HEADERS, ...eh };
            if (cookie) reqH['Cookie'] = cookie;
            if (body)   reqH['Content-Length'] = Buffer.byteLength(body);

            const res = await new Promise((resolve, reject) => {
                const req = mod.request({
                    hostname: urlObj.hostname,
                    port: parseInt(urlObj.port) || (urlObj.protocol === 'https:' ? 443 : 80),
                    path: urlObj.pathname + urlObj.search,
                    method: currentMethod, headers: reqH,
                    timeout: ms, rejectUnauthorized: false,
                }, r => {
                    if (r.headers['set-cookie']) this.cookies.setCookies(r.headers['set-cookie'], urlObj);
                    const chunks = [];
                    r.on('data', c => chunks.push(c));
                    r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, text: decompress(Buffer.concat(chunks), r.headers['content-encoding']) }));
                });
                req.on('error', reject);
                req.on('timeout', () => { req.destroy(); reject(new Error(`Timeout: ${currentMethod} ${current}`)); });
                if (body) req.write(body);
                req.end();
            });

            const isRedir = [301, 302, 303, 307, 308].includes(res.status);
            if (isRedir && allowRedirects && redirects < maxRedirects) {
                const loc = res.headers['location'];
                if (loc) {
                    current = new URL(loc, current).toString();
                    if ([301, 302, 303].includes(res.status)) { currentMethod = 'GET'; body = null; }
                    redirects++;
                    continue;
                }
            }
            return {
                status: res.status,
                statusCode: res.status,
                headers: res.headers,
                text: res.text,
                location: res.headers['location'] || null,
                json() { try { return JSON.parse(res.text); } catch { throw new Error(`JSON parse: ${res.text.slice(0, 200)}`); } },
            };
        }
    }

    get(url, opts = {})  { return this.request('GET',  url, opts); }
    post(url, opts = {}) { return this.request('POST', url, opts); }
}

module.exports = { HttpSession, CookieJar };
