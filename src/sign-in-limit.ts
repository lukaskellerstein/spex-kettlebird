import type { DatabaseSync } from 'node:sqlite';
import { normalEmail } from './accounts.ts';
import { transaction } from './transaction.ts';

/** 5 wrong passwords for one email in 15 minutes stop sign-in for that email for 15 minutes (spec 003, A9). */
export const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const BLOCK_MS = 15 * 60 * 1000;

/**
 * Schema step 9: wrong passwords and stopped sign-ins, for each typed email. An email with
 * no account counts the same way, so a stop does not show if the email exists.
 */
export function createSignInLimitTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE sign_in_failures (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL,
      at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX sign_in_failures_email ON sign_in_failures (email, at);
    CREATE TABLE sign_in_blocks (
      email TEXT PRIMARY KEY,
      until INTEGER NOT NULL
    ) STRICT;
  `);
}

/** True while sign-in for this email is stopped. */
export function isBlocked(db: DatabaseSync, email: string, now = Date.now()): boolean {
  const row = db.prepare('SELECT until FROM sign_in_blocks WHERE email = ?').get(normalEmail(email));
  return row !== undefined && Number(row.until) > now;
}

/** Counts one wrong password. True if this one stops sign-in for the email. */
export function recordFailure(db: DatabaseSync, email: string, now = Date.now()): boolean {
  const address = normalEmail(email);
  return transaction(db, () => {
    db.prepare('DELETE FROM sign_in_failures WHERE at <= ?').run(now - WINDOW_MS);
    db.prepare('DELETE FROM sign_in_blocks WHERE until <= ?').run(now);
    db.prepare('INSERT INTO sign_in_failures (email, at) VALUES (?, ?)').run(address, now);
    const count = Number(db.prepare('SELECT count(*) AS n FROM sign_in_failures WHERE email = ?').get(address)?.n);
    if (count < MAX_FAILURES) return false;
    db.prepare('INSERT OR REPLACE INTO sign_in_blocks (email, until) VALUES (?, ?)').run(address, now + BLOCK_MS);
    db.prepare('DELETE FROM sign_in_failures WHERE email = ?').run(address);
    return true;
  });
}

/** A right password starts the count again. */
export function clearFailures(db: DatabaseSync, email: string): void {
  db.prepare('DELETE FROM sign_in_failures WHERE email = ?').run(normalEmail(email));
}
