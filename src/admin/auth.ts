import crypto from 'node:crypto';
import { tx, nowIso, type Db } from '../db.ts';

export const SESSION_COOKIE = 'kb_admin';
export const SESSION_DAYS = 7;
export const MIN_PASSWORD_LENGTH = 10;

export type Admin = { id: number; name: string; email: string };

// ---------------------------------------------------------------------------
// Passwords: scrypt with a random salt per password.

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

function scrypt(password: string, salt: Buffer, params: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_LENGTH, { ...params, maxmem: SCRYPT.maxmem }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, N, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password, Buffer.from(salt, 'base64'), { N: Number(N), r: Number(r), p: Number(p) });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

/** A hash to compare against when the email is unknown, so a wrong email takes as long as a wrong password. */
let dummyHash: Promise<string> | null = null;
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(crypto.randomBytes(16).toString('hex'));
  return dummyHash;
}

// ---------------------------------------------------------------------------
// Owner accounts

export function adminCount(db: Db): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM admins').get() as { n: number }).n;
}

export function findAdminByEmail(db: Db, email: string): (Admin & { passwordHash: string }) | null {
  const row = db.prepare('SELECT id, name, email, password_hash FROM admins WHERE email = ?').get(email) as
    | { id: number; name: string; email: string; password_hash: string }
    | undefined;
  return row ? { id: row.id, name: row.name, email: row.email, passwordHash: row.password_hash } : null;
}

export function getAdminHash(db: Db, adminId: number): string {
  return (db.prepare('SELECT password_hash FROM admins WHERE id = ?').get(adminId) as { password_hash: string })
    .password_hash;
}

/** First setup: creates the owner accounts. Only works while there is no account. */
export function createOwners(db: Db, owners: { name: string; email: string; passwordHash: string }[]): boolean {
  return tx(db, () => {
    if (adminCount(db) > 0) return false;
    const insert = db.prepare('INSERT INTO admins (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)');
    for (const o of owners) insert.run(o.name, o.email, o.passwordHash, nowIso());
    return true;
  });
}

export function setPasswordHash(db: Db, adminId: number, passwordHash: string, keepSessionToken: string): void {
  tx(db, () => {
    db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(passwordHash, adminId);
    // Sign out every other browser of this owner.
    db.prepare('DELETE FROM sessions WHERE admin_id = ? AND token_hash != ?').run(adminId, sha256(keepSessionToken));
  });
}

// ---------------------------------------------------------------------------
// Sessions: the browser holds a random token; the database holds only its hash.

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('base64url');
}

export function createSession(db: Db, adminId: number): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 3600 * 1000);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now.toISOString());
  db.prepare('INSERT INTO sessions (token_hash, admin_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    sha256(token),
    adminId,
    now.toISOString(),
    expires.toISOString(),
  );
  return token;
}

export function adminForSession(db: Db, token: string): Admin | null {
  const row = db
    .prepare(
      `SELECT a.id, a.name, a.email FROM sessions s JOIN admins a ON a.id = s.admin_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(sha256(token), nowIso()) as Admin | undefined;
  return row ?? null;
}

export function deleteSession(db: Db, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

/** Every back office form carries this value. Another web site cannot know it. */
export function csrfToken(sessionToken: string): string {
  return sha256(`csrf:${sessionToken}`);
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------------------------------------------------------------------------
// Login throttle: after 5 wrong passwords, that email from that address waits 15 minutes.

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

export class LoginThrottle {
  readonly #fails = new Map<string, { count: number; lockedUntil: number }>();

  isLocked(key: string, now = Date.now()): boolean {
    const entry = this.#fails.get(key);
    return entry !== undefined && entry.lockedUntil > now;
  }

  fail(key: string, now = Date.now()): void {
    const entry = this.#fails.get(key) ?? { count: 0, lockedUntil: 0 };
    entry.count += 1;
    if (entry.count >= MAX_FAILS) {
      entry.lockedUntil = now + LOCK_MS;
      entry.count = 0;
    }
    this.#fails.set(key, entry);
  }

  succeed(key: string): void {
    this.#fails.delete(key);
  }
}

/** A one-time code for the first setup, printed in the terminal. Only someone at this machine sees it. */
export function newSetupCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}
