import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** The cookie of a signed-in owner. It holds only a random token (spec 003, A4). */
export const SESSION_COOKIE = 'kb_admin';
/** A session ends 7 days after its last use (spec 003, D3). */
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
const SESSION_MS = SESSION_SECONDS * 1000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Schema step 7: the sessions of signed-in owners. `id` is the SHA-256 of the cookie token,
 * so the data file alone does not let anyone in.
 */
export function createSessionsTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
      csrf TEXT NOT NULL,
      last_used INTEGER NOT NULL
    ) STRICT
  `);
}

export type Session = { accountId: number; email: string; csrf: string };

/** 256 random bits, as 43 base64url characters. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

function idOf(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

/** True if `given` is the expected token. The time it takes does not show how much matched. */
export function sameToken(given: string | null | undefined, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A new session for an account. Returns the token for the cookie. */
export function startSession(db: DatabaseSync, accountId: number, now = Date.now()): string {
  db.prepare('DELETE FROM sessions WHERE last_used <= ?').run(now - SESSION_MS);
  const token = newToken();
  db.prepare('INSERT INTO sessions (id, account_id, csrf, last_used) VALUES (?, ?, ?, ?)').run(
    idOf(token),
    accountId,
    newToken(),
    now,
  );
  return token;
}

/** The session of a cookie token, and its use moves the end on. An ended session is removed. */
export function useSession(db: DatabaseSync, token: string | undefined, now = Date.now()): Session | undefined {
  if (!token || !TOKEN.test(token)) return undefined;
  const id = idOf(token);
  const row = db
    .prepare(
      `SELECT s.account_id, s.csrf, s.last_used, a.email
       FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.id = ?`,
    )
    .get(id);
  if (!row) return undefined;
  if (Number(row.last_used) <= now - SESSION_MS) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return undefined;
  }
  db.prepare('UPDATE sessions SET last_used = ? WHERE id = ?').run(now, id);
  return { accountId: Number(row.account_id), email: String(row.email), csrf: String(row.csrf) };
}

export function endSession(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(idOf(token));
}

/** Ends every session of an account, for example after a new password (spec 003, D5). */
export function endSessionsOf(db: DatabaseSync, accountId: number): void {
  db.prepare('DELETE FROM sessions WHERE account_id = ?').run(accountId);
}

/** The Set-Cookie value for a session token. An empty token clears the cookie. */
export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${token ? SESSION_SECONDS : 0}`;
}
