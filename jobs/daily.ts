import type { Db } from "@/modules/platform/db";
import { expireOpenCheckouts, processProviderEvent } from "@/modules/checkout/checkout";
import { retryUnsentConfirmations } from "@/modules/orders/confirmation";
import { logEvent } from "@/modules/platform/log";
import { notifyOwners } from "@/modules/platform/mail";
import type { PaymentProvider } from "@/modules/platform/payment";

export interface DailyResult {
  expired: number;
  repaired: number;
  unmatched: number;
  confirmationsSent: number;
}

const LOOKBACK_DAYS = 3;

/**
 * Daily safety net (AD-8). Safe to run twice: every step only acts on what is still wrong.
 *  1. close checkouts whose hold has run out
 *  2. compare the provider's completed payments with our orders; create any missing order through the
 *     same path as the webhook, or tell the owners when a payment cannot be matched
 *  3. retry confirmation emails that did not go out
 */
export async function runDaily(db: Db, provider: PaymentProvider, now = new Date()): Promise<DailyResult> {
  const expired = await expireOpenCheckouts(db);

  let repaired = 0;
  const unmatched: string[] = [];
  const since = new Date(now.getTime() - LOOKBACK_DAYS * 86400_000);
  for (const p of await provider.listPaid(since)) {
    const has = await db.query(`SELECT 1 FROM orders WHERE provider_session_id = $1`, [p.sessionId]);
    if (has.rows.length) continue;
    const out = await processProviderEvent(db, { kind: "paid", sessionId: p.sessionId, checkoutId: p.checkoutId, amountCents: p.amountCents });
    if (out.result === "created") {
      repaired++;
      logEvent("order_repaired", { session: p.sessionId });
    } else if (out.result === "unknown") {
      unmatched.push(p.sessionId);
    } // "flagged" already told the owners
  }
  if (unmatched.length) {
    await notifyOwners(
      "Payments without an order",
      `These payments were completed at the payment provider but match no checkout of ours. Please check them in the provider's dashboard:\n${unmatched.join("\n")}`,
    );
  }

  const confirmationsSent = await retryUnsentConfirmations(db);
  const result = { expired, repaired, unmatched: unmatched.length, confirmationsSent };
  logEvent("daily_job", result);
  return result;
}
