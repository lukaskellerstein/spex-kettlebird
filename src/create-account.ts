import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline/promises";
import type { DatabaseSync } from "node:sqlite";
import { createUser, normalizeEmail } from "./auth.ts";
import { openDb } from "./db.ts";

export const MIN_PASSWORD = 10;

export type AddResult = "created" | "exists" | "bad-email" | "short-password";

/** Create a back-office account. A duplicate email is refused. This is the only way to make an account (spec 002, A3). */
export function addAccount(db: DatabaseSync, email: string, password: string): AddResult {
  const e = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return "bad-email";
  if (password.length < MIN_PASSWORD) return "short-password";
  if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(e)) return "exists";
  createUser(db, e, password);
  return "created";
}

async function main(): Promise<number> {
  const email = process.argv[2];
  if (!email) {
    console.error("Usage: npm run create-account -- <email>   (the password is asked, or read from KB_PASSWORD)");
    return 2;
  }
  let password = process.env.KB_PASSWORD;
  if (password === undefined) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    password = await rl.question(`Password (at least ${MIN_PASSWORD} characters): `);
    rl.close();
  }
  const dbFile = process.env.KETTLEBIRD_DB ?? "data/kettlebird.db";
  mkdirSync(dirname(dbFile), { recursive: true });
  const result = addAccount(openDb(dbFile), email, password);
  const messages: Record<AddResult, string> = {
    created: `Account created for ${normalizeEmail(email)}.`,
    exists: `An account for ${normalizeEmail(email)} already exists. Nothing was changed.`,
    "bad-email": "That is not an email address.",
    "short-password": `The password must have at least ${MIN_PASSWORD} characters.`,
  };
  (result === "created" ? console.log : console.error)(messages[result]);
  return result === "created" ? 0 : 1;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  process.exitCode = await main();
}
