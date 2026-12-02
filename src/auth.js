// Back-office login: two people, email + password, a session cookie.
// Accounts are created only from the command line (npm run admin), so nobody can sign up through the web.
import crypto from 'node:crypto';
import { parseCookies } from './util.js';

const SESSION_HOURS = 12;
export const SESSION_COOKIE = 'kb_admin';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  const [kind, saltB64, hashB64] = String(stored).split('$');
  if (kind !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

export function addAdmin(db, email, password) {
  email = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('That is not a valid email address.');
  if (String(password).length < 10) throw new Error('Use a password of at least 10 characters.');
  const hash = hashPassword(password);
  const hit = db.prepare('SELECT id FROM admins WHERE email = ?').get(email);
  if (hit) {
    db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hash, hit.id);
    db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(hit.id);
    return 'updated';
  }
  const count = db.prepare('SELECT COUNT(*) AS n FROM admins').get().n;
  if (count >= 2) throw new Error('There are already two admins. Remove one first (npm run admin -- remove EMAIL).');
  db.prepare('INSERT INTO admins (email, password_hash) VALUES (?, ?)').run(email, hash);
  return 'created';
}

// Slow down guessing: after 5 wrong tries from one address+email, wait 10 minutes.
const failures = new Map();
const WINDOW_MS = 10 * 60 * 1000;

function failKey(ip, email) { return `${ip}|${String(email).toLowerCase()}`; }

export function loginBlocked(ip, email) {
  const f = failures.get(failKey(ip, email));
  return !!f && f.count >= 5 && Date.now() - f.last < WINDOW_MS;
}

export function login(db, ip, email, password) {
  if (loginBlocked(ip, email)) return { error: 'Too many wrong tries. Please wait ten minutes.' };
  const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(String(email).trim().toLowerCase());
  // Always spend the hashing time, so the answer does not reveal whether the email exists.
  const ok = admin ? verifyPassword(String(password), admin.password_hash)
    : (verifyPassword(String(password), 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '=='), false);
  if (!ok) {
    const k = failKey(ip, email);
    const f = failures.get(k);
    failures.set(k, { count: f && Date.now() - f.last < WINDOW_MS ? f.count + 1 : 1, last: Date.now() });
    return { error: 'Email or password is wrong.' };
  }
  failures.delete(failKey(ip, email));
  const token = crypto.randomBytes(32).toString('base64url');
  const csrf = crypto.randomBytes(18).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token, admin_id, csrf, expires_at) VALUES (?,?,?,?)')
    .run(token, admin.id, csrf, Date.now() + SESSION_HOURS * 3600 * 1000);
  return { token, maxAge: SESSION_HOURS * 3600 };
}

export function logout(db, token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(String(token));
}

/** Returns { admin, csrf } for a valid session cookie, else null. */
export function currentAdmin(db, req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const row = db.prepare(`SELECT s.token, s.csrf, s.expires_at, a.id, a.email FROM sessions s
                          JOIN admins a ON a.id = s.admin_id WHERE s.token = ?`).get(token);
  if (!row || row.expires_at < Date.now()) return null;
  return { token: row.token, csrf: row.csrf, admin: { id: row.id, email: row.email } };
}
