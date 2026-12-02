import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Db } from "@/modules/platform/db";
import { isOwnerEmail, sessionSecret, shop } from "@/modules/platform/config";
import { sendMail } from "@/modules/platform/mail";

export const SESSION_COOKIE = "kb_session";
const LINK_MINUTES = 15;
const SESSION_DAYS = 14;

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/** Always answers the same to the caller; sends a link only for allowlisted owner emails (AD-5). */
export async function requestLoginLink(db: Db, emailInput: string): Promise<void> {
  const email = emailInput.trim().toLowerCase();
  if (!isOwnerEmail(email)) return;
  const token = randomBytes(32).toString("base64url");
  await db.query(`INSERT INTO login_token (token_hash, email, expires_at) VALUES ($1,$2, now() + ($3 || ' minutes')::interval)`, [
    hash(token),
    email,
    String(LINK_MINUTES),
  ]);
  const url = `${shop.baseUrl}/login/verify?token=${token}`;
  await sendMail({
    to: email,
    subject: `Sign in to ${shop.name}`,
    text: `Open this link to sign in to the ${shop.name} back office (valid ${LINK_MINUTES} minutes, works once):\n\n${url}\n`,
  });
}

/** Single use: returns the owner email, or null when unknown, used, expired or no longer an owner. */
export async function consumeLoginToken(db: Db, token: string): Promise<string | null> {
  const r = await db.query<{ email: string }>(
    `UPDATE login_token SET used_at = now()
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING email`,
    [hash(token)],
  );
  const email = r.rows[0]?.email;
  return email && isOwnerEmail(email) ? email : null;
}

const sign = (payload: string) => createHmac("sha256", sessionSecret()).update(payload).digest("base64url");

export function createSession(email: string, now = Date.now()): { value: string; maxAge: number } {
  const payload = Buffer.from(JSON.stringify({ e: email, x: now + SESSION_DAYS * 86400_000 })).toString("base64url");
  return { value: `${payload}.${sign(payload)}`, maxAge: SESSION_DAYS * 86400 };
}

/** The one server-side owner check: valid signature, not expired, email still on the allowlist. */
export function ownerFromSession(value: string | undefined, now = Date.now()): string | null {
  if (!value) return null;
  const [payload, sig] = value.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const { e, x } = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof e !== "string" || typeof x !== "number" || x < now) return null;
    return isOwnerEmail(e) ? e : null;
  } catch {
    return null;
  }
}
