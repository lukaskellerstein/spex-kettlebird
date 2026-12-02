import type { DatabaseSync } from "node:sqlite";
import { buildConfirmation } from "./confirmation.ts";
import type { MailProvider } from "./mail.ts";
import { getOrder } from "./orders.ts";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/**
 * Confirmation emails wait in the `outbox` table until they are sent (spec 004, A4). A failed send
 * leaves the row unsent, so the next call tries it again; the order is never touched.
 * Returns how many emails were sent and how many are still waiting.
 */
export async function sendPending(db: DatabaseSync, mail: MailProvider): Promise<{ sent: number; failed: number }> {
  const rows = db.prepare("SELECT id, order_id AS orderId FROM outbox WHERE sent_at IS NULL ORDER BY id").all() as {
    id: number;
    orderId: number;
  }[];
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const order = getOrder(db, row.orderId);
      if (!order) throw new Error(`order ${row.orderId} not found`);
      await mail.send(buildConfirmation(order));
      db.prepare(`UPDATE outbox SET sent_at = ${NOW}, attempts = attempts + 1, last_error = NULL WHERE id = ?`).run(row.id);
      sent += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      db.prepare("UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?").run(message, row.id);
      console.error(`confirmation email for order ${row.orderId} was not sent; it will be tried again`);
      failed += 1;
    }
  }
  return { sent, failed };
}
