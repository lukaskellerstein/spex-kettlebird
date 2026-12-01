// Back office users and sessions. There is no sign-up page:
// the owners add users with "npm run user:add".

import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import type { Db } from "./db.ts";
import type { AdminSession } from "./context.ts";

export const SESSION_COOKIE = "kb_admin";
export const SESSION_DAYS = 14;
export const MIN_PASSWORD_LENGTH = 10;

const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 32, maxmem: 64 * 1024 * 1024 };

/**
 * Lets only a few slow jobs run at the same time; the others wait in line.
 * scrypt runs on Node's small thread pool (4 threads). Two of them stay free
 * for other work, for example the DNS lookups before a call to Stripe.
 */
export class Gate {
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  readonly maxRunning: number;
  readonly maxWaiting: number;

  constructor(maxRunning: number, maxWaiting: number) {
    this.maxRunning = maxRunning;
    this.maxWaiting = maxWaiting;
  }

  /** True when the line is so long that a new job must not join it. */
  get full(): boolean {
    return this.running >= this.maxRunning && this.waiting.length >= this.maxWaiting;
  }

  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.running < this.maxRunning) this.running++;
    else await new Promise<void>((resolve) => this.waiting.push(resolve));
    try {
      return await job();
    } finally {
      const next = this.waiting.shift();
      if (next) next(); // The place goes straight to the next job in line.
      else this.running--;
    }
  }
}

const scryptGate = new Gate(2, 20);

/** True when so many password checks wait that a login must try again later. */
export function passwordChecksBusy(): boolean {
  return scryptGate.full;
}

function scryptAsync(password: string, salt: Buffer, keylen: number, options: ScryptOptions): Promise<Buffer> {
  return scryptGate.run(
    () =>
      new Promise((resolve, reject) => {
        scrypt(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key)));
      }),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: SCRYPT.maxmem });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scryptAsync(password, Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Used when the email is unknown, so a wrong email takes as long as a wrong password.
// Made on the first need, so starting the server or the CLI does not wait for it.
let dummyHash: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  return dummyHash;
}

export function checkNewPassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `The password must have at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > 200) return "The password is too long.";
  return null;
}

export type User = { id: number; email: string; name: string };

export async function createUser(db: Db, u: { email: string; name: string; password: string }, now: Date): Promise<User> {
  const problem = checkNewPassword(u.password);
  if (problem) throw new Error(problem);
  const email = u.email.trim().toLowerCase();
  const hash = await hashPassword(u.password);
  const id = Number(
    db
      .prepare("INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)")
      .run(email, u.name.trim(), hash, now.toISOString()).lastInsertRowid,
  );
  return { id, email, name: u.name.trim() };
}

/** Set a new password. Also logs the user out everywhere. Returns false if there is no such user. */
export async function setPassword(db: Db, email: string, password: string): Promise<boolean> {
  const problem = checkNewPassword(password);
  if (problem) throw new Error(problem);
  const hash = await hashPassword(password);
  const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email.trim().toLowerCase()) as
    | { id: number }
    | undefined;
  if (!user) return false;
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, user.id);
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
  return true;
}

export function listUsers(db: Db): User[] {
  return db.prepare("SELECT id, email, name FROM users ORDER BY id").all() as User[];
}

function sessionId(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Check email and password. On success, start a session and return its secret token. */
export async function login(db: Db, email: string, password: string, now: Date): Promise<{ token: string; userId: number } | null> {
  const user = db.prepare("SELECT id, password_hash FROM users WHERE email = ?").get(email.trim().toLowerCase()) as
    | { id: number; password_hash: string }
    | undefined;
  const ok = await verifyPassword(password, user?.password_hash ?? (await getDummyHash()));
  if (!user || !ok) return null;
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 3600 * 1000);
  db.prepare("INSERT INTO sessions (id, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").run(
    sessionId(token),
    user.id,
    randomBytes(24).toString("base64url"),
    now.toISOString(),
    expires.toISOString(),
  );
  return { token, userId: user.id };
}

export function getSession(db: Db, token: string | undefined, now: Date): AdminSession | null {
  if (!token) return null;
  const id = sessionId(token);
  const row = db
    .prepare(
      `SELECT s.id, s.user_id, s.csrf_token, s.expires_at, u.name, u.email
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    )
    .get(id) as
    | { id: string; user_id: number; csrf_token: string; expires_at: string; name: string; email: string }
    | undefined;
  if (!row || row.expires_at <= now.toISOString()) return null;
  return { sessionId: row.id, userId: row.user_id, name: row.name, email: row.email, csrfToken: row.csrf_token };
}

export function logout(db: Db, sessionIdValue: string): void {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionIdValue);
}

export function deleteExpiredSessions(db: Db, now: Date): void {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now.toISOString());
}

export async function changePassword(db: Db, userId: number, current: string, next: string): Promise<string | null> {
  const row = db.prepare("SELECT email, password_hash FROM users WHERE id = ?").get(userId) as
    | { email: string; password_hash: string }
    | undefined;
  if (!row || !(await verifyPassword(current, row.password_hash))) return "The current password is wrong.";
  const problem = checkNewPassword(next);
  if (problem) return problem;
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(await hashPassword(next), userId);
  return null;
}

/**
 * Counts login tries per address that did not succeed. Too many in a short time: wait.
 * Count a try with fail() before the password check, because the check is slow and
 * other tries from the same address can start meanwhile. succeed() clears the count.
 */
export class LoginLimiter {
  private readonly failures = new Map<string, { count: number; resetAt: number }>();
  readonly maxFailures: number;
  readonly windowMs: number;

  constructor(maxFailures = 8, windowMs = 15 * 60_000) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
  }

  blocked(key: string, now: number): boolean {
    const f = this.failures.get(key);
    if (!f) return false;
    if (f.resetAt <= now) {
      this.failures.delete(key);
      return false;
    }
    return f.count >= this.maxFailures;
  }

  fail(key: string, now: number): void {
    const f = this.failures.get(key);
    if (!f || f.resetAt <= now) this.failures.set(key, { count: 1, resetAt: now + this.windowMs });
    else f.count++;
    if (this.failures.size > 10_000) this.failures.clear(); // Keep memory small under attack.
  }

  succeed(key: string): void {
    this.failures.delete(key);
  }
}
