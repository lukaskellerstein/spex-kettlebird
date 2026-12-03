// Tiny web toolkit: routing, forms, multipart, cookies, signed values, HTML escaping.
import crypto from 'node:crypto';
import { config } from './config.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const money = (cents) =>
  new Intl.NumberFormat('en', { style: 'currency', currency: config.currency.toUpperCase() }).format(cents / 100);

export const sign = (value) =>
  value + '.' + crypto.createHmac('sha256', config.secret).update(value).digest('base64url');
export function unsign(signed) {
  if (typeof signed !== 'string') return null;
  const i = signed.lastIndexOf('.');
  if (i < 0) return null;
  const value = signed.slice(0, i);
  const a = Buffer.from(sign(value)), b = Buffer.from(signed);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? value : null;
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export async function readBody(req, limit = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function parseMultipart(buf, boundary) {
  const fields = {}, files = {};
  const delim = Buffer.from('--' + boundary);
  let pos = buf.indexOf(delim);
  while (pos >= 0) {
    const next = buf.indexOf(delim, pos + delim.length);
    if (next < 0) break;
    const part = buf.subarray(pos + delim.length + 2, next - 2); // strip CRLF around
    const split = part.indexOf('\r\n\r\n');
    if (split > 0) {
      const head = part.subarray(0, split).toString('utf8');
      const body = part.subarray(split + 4);
      const name = /name="([^"]*)"/.exec(head)?.[1];
      const filename = /filename="([^"]*)"/.exec(head)?.[1];
      const type = /content-type:\s*(\S+)/i.exec(head)?.[1];
      if (name && filename !== undefined) { if (filename) files[name] = { filename, type, data: body }; }
      else if (name) fields[name] = body.toString('utf8');
    }
    pos = next;
  }
  return { fields, files };
}

export async function parseRequest(req) {
  const ct = req.headers['content-type'] || '';
  if (req.method === 'GET' || req.method === 'HEAD') return { raw: Buffer.alloc(0), form: {}, files: {} };
  const raw = await readBody(req);
  if (ct.startsWith('multipart/form-data')) {
    const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(ct);
    const { fields, files } = parseMultipart(raw, boundary[1] || boundary[2]);
    return { raw, form: fields, files };
  }
  if (ct.startsWith('application/x-www-form-urlencoded')) {
    const form = {};
    for (const [k, v] of new URLSearchParams(raw.toString('utf8'))) form[k] = form[k] === undefined ? v : [].concat(form[k], v);
    return { raw, form, files: {} };
  }
  return { raw, form: {}, files: {} };
}

export class Router {
  routes = [];
  add(method, pattern, handler) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '/?$');
    this.routes.push({ method, re, keys, handler });
  }
  get(p, h) { this.add('GET', p, h); }
  post(p, h) { this.add('POST', p, h); }
  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = r.re.exec(pathname);
      if (m) return { handler: r.handler, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
    }
    return null;
  }
}

// Response helpers attached to ctx
export const html = (body, status = 200, headers = {}) => ({ status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers }, body });
export const redirect = (to, headers = {}) => ({ status: 303, headers: { location: to, ...headers }, body: '' });
export const cookie = (name, value, { maxAge, httpOnly = true } = {}) =>
  `${name}=${encodeURIComponent(value)}; Path=/; SameSite=Lax${httpOnly ? '; HttpOnly' : ''}${maxAge !== undefined ? `; Max-Age=${maxAge}` : ''}`;
