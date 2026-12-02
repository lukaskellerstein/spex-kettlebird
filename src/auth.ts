import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** Back-office sign-in: email and password, hashed with scrypt; sessions are a signed HttpOnly cookie (spec 002, D1, D2). */

const SESSION_SECONDS = 8 * 60 * 60;
const SCRYPT = { N: 16384, r: 8, p: 1 } as const;
const KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, KEYLEN, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("hex")}$${key.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [alg, n, r, p, salt, key] = stored.split("$");
  if (alg !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "hex");
  const actual = scryptSync(password, Buffer.from(salt, "hex"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Checked when the email is unknown, so a wrong email costs the same time as a wrong password.
const DUMMY_HASH = hashPassword("not-a-real-password");

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Create (or update the password of) a back-office account. Used by the account command. */
export function createUser(db: DatabaseSync, email: string, password: string): number {
  const hash = hashPassword(password);
  db.prepare(
    "INSERT INTO users (email, password_hash) VALUES (?, ?) ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash",
  ).run(normalizeEmail(email), hash);
  const row = db.prepare("SELECT id FROM users WHERE email = ?").get(normalizeEmail(email)) as { id: number };
  return row.id;
}

/** The user id for a correct email and password, otherwise undefined. */
export function checkCredentials(db: DatabaseSync, email: string, password: string): number | undefined {
  const row = db
    .prepare("SELECT id, password_hash FROM users WHERE email = ?")
    .get(normalizeEmail(email)) as { id: number; password_hash: string } | undefined;
  const ok = verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  return row && ok ? row.id : undefined;
}

function sign(token: string, secret: string): string {
  return createHmac("sha256", secret).update(token).digest("hex");
}

/** Start a session for the user. Returns the cookie value: "<token>.<signature>". */
export function startSession(db: DatabaseSync, userId: number, secret: string): string {
  const token = randomBytes(24).toString("hex");
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  db.prepare("INSERT INTO admin_sessions (token, user_id, expires_at) VALUES (?, ?, ?)").run(token, userId, expires);
  return `${token}.${sign(token, secret)}`;
}

function tokenOf(cookieValue: string | undefined, secret: string): string | undefined {
  const m = /^([0-9a-f]{48})\.([0-9a-f]{64})$/.exec(cookieValue ?? "");
  if (!m) return undefined;
  const good = Buffer.from(sign(m[1]!, secret), "hex");
  const given = Buffer.from(m[2]!, "hex");
  return good.length === given.length && timingSafeEqual(good, given) ? m[1] : undefined;
}

/** The signed-in user id for this cookie value, or undefined. */
export function sessionUser(db: DatabaseSync, cookieValue: string | undefined, secret: string): number | undefined {
  const token = tokenOf(cookieValue, secret);
  if (!token) return undefined;
  const row = db
    .prepare("SELECT user_id FROM admin_sessions WHERE token = ? AND expires_at > ?")
    .get(token, Math.floor(Date.now() / 1000)) as { user_id: number } | undefined;
  return row?.user_id;
}

export function endSession(db: DatabaseSync, cookieValue: string | undefined, secret: string): void {
  const token = tokenOf(cookieValue, secret);
  if (token) db.prepare("DELETE FROM admin_sessions WHERE token = ?").run(token);
}

export const SESSION_COOKIE = "kb_admin";
export const SESSION_MAX_AGE = SESSION_SECONDS;
