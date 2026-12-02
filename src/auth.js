import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_MS = 12 * 60 * 60 * 1000;

/** "anna:pass1,tom:pass2" → Map(name → password) */
export function parseUsers(spec) {
  const m = new Map();
  for (const part of String(spec ?? '').split(',')) {
    const i = part.indexOf(':');
    if (i > 0) m.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return m;
}

function safeEqual(a, b) {
  const ha = createHmac('sha256', 'cmp').update(String(a)).digest();
  const hb = createHmac('sha256', 'cmp').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

export function checkLogin(users, name, password) {
  const real = users.get(name);
  const ok = safeEqual(password ?? '', real ?? '\u0000no-such-user');
  return real !== undefined && ok;
}

const mac = (payload, key) => createHmac('sha256', key).update(payload).digest('base64url');

export function signSession(user, key, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: now + SESSION_MS })).toString('base64url');
  return `${payload}.${mac(payload, key)}`;
}

export function readSession(cookie, key, now = Date.now()) {
  const [payload, sig] = String(cookie ?? '').split('.');
  if (!payload || !sig) return null;
  const want = mac(payload, key);
  if (sig.length !== want.length || !safeEqual(sig, want)) return null;
  try {
    const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return exp > now ? u : null;
  } catch { return null; }
}

export function makeLimiter({ max, windowMs }) {
  const hits = new Map();
  return {
    hit(key, now = Date.now()) {
      const recent = (hits.get(key) ?? []).filter(t => now - t < windowMs);
      if (recent.length >= max) { hits.set(key, recent); return false; }
      recent.push(now);
      hits.set(key, recent);
      return true;
    },
  };
}
