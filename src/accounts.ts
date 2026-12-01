import type { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { endSessionsOf } from './sessions.ts';
import { transaction } from './transaction.ts';

/** The shortest password the account command takes (spec 003, D4). */
export const MIN_PASSWORD = 12;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Schema step 6: the accounts of the owners. Only a salted scrypt hash of each password (spec 003, A1). */
export function createAccountsTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE accounts (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL
    ) STRICT
  `);
}

/** An email the way it is stored: no spaces around it, in small letters. */
export function normalEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isEmail(email: string): boolean {
  return email.length <= 200 && EMAIL.test(email);
}

// scrypt from node:crypto (spec 003, D2). N = 2^15 needs 32 MB of memory for each hash.
const KEY_LENGTH = 64;
const COST = { N: 32768, r: 8, p: 1 };

function scryptKey(password: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFC'), salt, keyLength, { ...options, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

/** A new salted hash: `scrypt$N$r$p$salt$hash`, salt and hash in base64. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptKey(password, salt, KEY_LENGTH, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64'), key.toString('base64')].join('$');
}

/** True if `password` gives the stored hash. */
export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [name, n, r, p, salt, hash] = stored.split('$');
  if (name !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scryptKey(password, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(key, expected);
}

export type Account = { id: number; email: string; passwordHash: string };

export function findAccount(db: DatabaseSync, email: string): Account | undefined {
  const row = db.prepare('SELECT id, email, password_hash FROM accounts WHERE email = ?').get(normalEmail(email));
  if (!row) return undefined;
  return { id: Number(row.id), email: String(row.email), passwordHash: String(row.password_hash) };
}

/** Adds an account, or sets a new password for an account that exists. A new password ends its sessions. */
export async function setAccount(db: DatabaseSync, email: string, password: string): Promise<'added' | 'changed'> {
  const address = normalEmail(email);
  const hash = await hashPassword(password);
  return transaction(db, () => {
    const known = findAccount(db, address);
    if (known) {
      db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(hash, known.id);
      endSessionsOf(db, known.id);
      return 'changed';
    }
    db.prepare('INSERT INTO accounts (email, password_hash) VALUES (?, ?)').run(address, hash);
    return 'added';
  });
}
