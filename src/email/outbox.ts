// Every email goes into the emails table first (the "outbox"), then we send it.
// If sending fails, a job tries again every minute, up to MAX_ATTEMPTS times.
// So an email is never lost when the mail server is down for a while.

import type { Db } from "../db.ts";
import type { Deps } from "../context.ts";
import { errorInfo } from "../log.ts";

export const MAX_ATTEMPTS = 6;

export type EmailRecord = {
  id: number;
  orderId: number | null;
  kind: string;
  to: string;
  subject: string;
  status: "pending" | "sent" | "failed";
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
};

/**
 * Queue an email. The same kind of email for the same order and address is queued only once.
 * This also holds for an email without an order (the unique index alone lets NULLs repeat).
 */
export function enqueueEmail(
  db: Db,
  e: { orderId: number | null; kind: string; to: string; subject: string; text: string; now: Date },
): void {
  db.prepare(
    `INSERT INTO emails (order_id, kind, to_addr, subject, body_text, created_at)
     SELECT ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM emails WHERE order_id IS ? AND kind = ? AND to_addr = ?)
     ON CONFLICT DO NOTHING`,
  ).run(e.orderId, e.kind, e.to, e.subject, e.text, e.now.toISOString(), e.orderId, e.kind, e.to);
}

const flushing = new WeakMap<Db, Promise<void>>();

/** Send every queued email. Only one flush runs at a time for a database. */
export function flushOutbox(deps: Deps): Promise<void> {
  let running = flushing.get(deps.db);
  if (!running) {
    running = sendPending(deps).finally(() => flushing.delete(deps.db));
    flushing.set(deps.db, running);
  }
  return running;
}

async function sendPending(deps: Deps): Promise<void> {
  const { db, mail, config, log, clock } = deps;
  const rows = db
    .prepare("SELECT id, to_addr, subject, body_text, attempts FROM emails WHERE status = 'pending' ORDER BY id LIMIT 50")
    .all() as { id: number; to_addr: string; subject: string; body_text: string; attempts: number }[];
  for (const r of rows) {
    try {
      await mail.send({ from: config.mailFrom, to: r.to_addr, subject: r.subject, text: r.body_text });
      db.prepare("UPDATE emails SET status = 'sent', sent_at = ?, attempts = attempts + 1 WHERE id = ?").run(
        clock().toISOString(),
        r.id,
      );
    } catch (err) {
      const attempts = r.attempts + 1;
      const status = attempts >= MAX_ATTEMPTS ? "failed" : "pending";
      const message = err instanceof Error ? err.message : String(err);
      db.prepare("UPDATE emails SET status = ?, attempts = ?, last_error = ? WHERE id = ?").run(
        status,
        attempts,
        message.slice(0, 500),
        r.id,
      );
      log.warn(`Email ${r.id} to ${r.to_addr} failed (try ${attempts} of ${MAX_ATTEMPTS})`, errorInfo(err));
    }
  }
}

export function emailsForOrder(db: Db, orderId: number): EmailRecord[] {
  const rows = db.prepare("SELECT * FROM emails WHERE order_id = ? ORDER BY id").all(orderId) as {
    id: number;
    order_id: number | null;
    kind: string;
    to_addr: string;
    subject: string;
    status: EmailRecord["status"];
    attempts: number;
    last_error: string | null;
    created_at: string;
    sent_at: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    kind: r.kind,
    to: r.to_addr,
    subject: r.subject,
    status: r.status,
    attempts: r.attempts,
    lastError: r.last_error,
    createdAt: r.created_at,
    sentAt: r.sent_at,
  }));
}

/** Try a failed email again (back office button). */
export function retryEmail(db: Db, id: number): void {
  db.prepare("UPDATE emails SET status = 'pending', attempts = 0 WHERE id = ? AND status = 'failed'").run(id);
}
