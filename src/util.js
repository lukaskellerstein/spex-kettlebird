import { config } from './config.js';

// ---------- HTML templates that escape by default ----------

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s ?? ''));

export function esc(v) {
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(esc).join('');
  if (v === null || v === undefined || v === false) return '';
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** html`<p>${userText}</p>` — values are escaped unless wrapped in raw() or produced by another html``. */
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += esc(v) + strings[i + 1]; });
  return new Raw(out);
}

// ---------- money ----------

export function money(cents, currency = config.currency) {
  return new Intl.NumberFormat(config.locale, { style: 'currency', currency }).format(cents / 100);
}

export function priceInput(cents) {
  return cents === undefined || cents === null ? '' : (cents / 100).toFixed(2);
}

export function dateTime(sqlite) {
  if (!sqlite) return '';
  const d = new Date(sqlite.replace(' ', 'T') + 'Z');
  return d.toLocaleString(config.locale, { dateStyle: 'medium', timeStyle: 'short' });
}

// ---------- requests ----------

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore */ }
  }
  return out;
}

export function cookieHeader(name, value, { maxAge, httpOnly = true } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'SameSite=Lax'];
  if (httpOnly) parts.push('HttpOnly');
  if (config.secureCookies) parts.push('Secure');
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  return parts.join('; ');
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Upload too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** Parse a form post. Returns { fields, files } where files[name] = { filename, type, data }. */
export async function parseForm(req, limit) {
  const type = req.headers['content-type'] || '';
  const body = await readBody(req, limit);
  const fields = {};
  const files = {};
  if (type.startsWith('application/x-www-form-urlencoded')) {
    for (const [k, v] of new URLSearchParams(body.toString('utf8'))) addField(fields, k, v);
  } else if (type.startsWith('multipart/form-data')) {
    const m = type.match(/boundary=(?:"([^"]+)"|([^;]+))/);
    if (!m) throw new HttpError(400, 'Bad form');
    const boundary = Buffer.from('--' + (m[1] || m[2]));
    let pos = body.indexOf(boundary);
    while (pos >= 0) {
      const next = body.indexOf(boundary, pos + boundary.length);
      if (next < 0) break;
      const part = body.subarray(pos + boundary.length + 2, next - 2); // strip CRLF around the part
      const split = part.indexOf('\r\n\r\n');
      if (split > 0) {
        const head = part.subarray(0, split).toString('utf8');
        const data = part.subarray(split + 4);
        const name = head.match(/name="([^"]*)"/)?.[1];
        const filename = head.match(/filename="([^"]*)"/)?.[1];
        if (name !== undefined) {
          if (filename !== undefined) {
            if (filename) files[name] = { filename, type: head.match(/Content-Type:\s*(\S+)/i)?.[1] || '', data };
          } else addField(fields, name, data.toString('utf8'));
        }
      }
      pos = next;
    }
  }
  return { fields, files };
}

function addField(fields, k, v) {
  if (k in fields) fields[k] = [].concat(fields[k], v);
  else fields[k] = v;
}

// ---------- responses ----------

export function send(res, status, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  res.writeHead(status, { 'Content-Length': buf.length, ...headers });
  res.end(buf);
}

export function sendHtml(res, page, status = 200, headers = {}) {
  send(res, status, String(page), {
    'Content-Type': 'text/html; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cache-Control': 'no-store',
    ...headers,
  });
}

export function redirect(res, location, headers = {}) {
  res.writeHead(303, { Location: location, ...headers });
  res.end();
}
