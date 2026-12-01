// Back office users and login sessions. There is no sign-up page: users are
// added on the server with `npm run user add <email>`.

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { type Db, now } from './db.ts';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number, opts: crypto.ScryptOptions) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1 };
const SESSION_DAYS = 14;
export const SESSION_COOKIE = 'kb_session';
export const MIN_PASSWORD = 10;

export interface User {
  id: number;
  email: string;
  created_at: string;
}

export interface Session {
  user: User;
  csrf: string;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return crypto.timingSafeEqual(actual, expected);
}

// A fixed hash to compare against when the email is unknown, so that a wrong
// email takes as long as a wrong password.
let dummyHash: Promise<string> | null = null;

export async function checkLogin(db: Db, email: string, password: string): Promise<User | null> {
  const row = db.get<User & { password_hash: string }>('SELECT * FROM users WHERE email = ?', email);
  if (!row) {
    dummyHash ??= hashPassword('not a real password');
    await verifyPassword(password, await dummyHash);
    return null;
  }
  if (!(await verifyPassword(password, row.password_hash))) return null;
  return { id: row.id, email: row.email, created_at: row.created_at };
}

export async function setUser(db: Db, email: string, password: string): Promise<'added' | 'changed'> {
  if (password.length < MIN_PASSWORD) throw new Error(`The password must have at least ${MIN_PASSWORD} characters.`);
  const hash = await hashPassword(password);
  const existing = db.get<User>('SELECT * FROM users WHERE email = ?', email);
  if (existing) {
    db.tx(() => {
      db.run('UPDATE users SET password_hash = ? WHERE id = ?', hash, existing.id);
      // A new password logs out every open session of this user.
      db.run('DELETE FROM sessions WHERE user_id = ?', existing.id);
    });
    return 'changed';
  }
  db.run('INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)', email, hash, now());
  return 'added';
}

export function removeUser(db: Db, email: string): boolean {
  return db.run('DELETE FROM users WHERE email = ?', email).changes === 1;
}

export function listUsers(db: Db): User[] {
  return db.all<User>('SELECT id, email, created_at FROM users ORDER BY email');
}

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export function createSession(db: Db, userId: number): { token: string; maxAge: number } {
  const token = crypto.randomBytes(32).toString('base64url');
  const maxAge = SESSION_DAYS * 24 * 3600;
  db.run(
    'INSERT INTO sessions (token_hash, user_id, csrf, expires_at) VALUES (?, ?, ?, ?)',
    sha256(token),
    userId,
    crypto.randomBytes(24).toString('base64url'),
    new Date(Date.now() + maxAge * 1000).toISOString(),
  );
  db.run('DELETE FROM sessions WHERE expires_at < ?', now());
  return { token, maxAge };
}

export function sessionFor(db: Db, token: string | undefined): Session | null {
  if (!token) return null;
  const row = db.get<{ csrf: string; expires_at: string; id: number; email: string; created_at: string }>(
    `SELECT s.csrf, s.expires_at, u.id, u.email, u.created_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    sha256(token),
  );
  if (!row || row.expires_at < now()) return null;
  return { user: { id: row.id, email: row.email, created_at: row.created_at }, csrf: row.csrf };
}

export function endSession(db: Db, token: string | undefined): void {
  if (token) db.run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
}

export function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Counts failed logins. After too many, login waits 15 minutes. */
export class LoginLimiter {
  private readonly fails = new Map<string, { count: number; since: number }>();
  private readonly max: number;
  private readonly windowMs: number;

  constructor(max = 10, windowMs = 15 * 60_000) {
    this.max = max;
    this.windowMs = windowMs;
  }

  blocked(key: string): boolean {
    const f = this.fails.get(key);
    if (!f) return false;
    if (Date.now() - f.since > this.windowMs) {
      this.fails.delete(key);
      return false;
    }
    return f.count >= this.max;
  }

  fail(key: string): void {
    const f = this.fails.get(key);
    if (!f || Date.now() - f.since > this.windowMs) this.fails.set(key, { count: 1, since: Date.now() });
    else f.count++;
  }

  reset(key: string): void {
    this.fails.delete(key);
  }
}
