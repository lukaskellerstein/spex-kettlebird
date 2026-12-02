import type { Db } from "@/modules/platform/db";
import { shop } from "@/modules/platform/config";
import { logEvent } from "@/modules/platform/log";
import { sendMail } from "@/modules/platform/mail";
import { formatMoney } from "@/modules/platform/money";
import { getOrder } from "./orders";

export const MAX_CONFIRMATION_ATTEMPTS = 10;

/**
 * Sent only after the order is committed (AD-7). A failure is recorded and never touches the order;
 * the daily job retries until it works. Sends at most once per order.
 */
export async function sendOrderConfirmation(db: Db, orderId: string): Promise<boolean> {
  const sent = await db.query<{ sent: boolean }>(`SELECT confirmation_sent_at IS NOT NULL AS sent FROM orders WHERE id = $1`, [orderId]);
  if (!sent.rows.length || sent.rows[0].sent) return false;
  const o = await getOrder(db, orderId);
  if (!o) return false;
  const money = (c: number) => formatMoney(c, o.currency, shop.locale);
  const lines = o.lines
    .map((l) => `  ${l.quantity} × ${l.product_name}${l.variant_label ? ` (${l.variant_label})` : ""} — ${money(l.unit_price_cents * l.quantity)}`)
    .join("\n");
  const text = [
    `Hello ${o.customer_name},`,
    "",
    `Thank you for your order at ${shop.name}. We have received your payment.`,
    "",
    `Order number: #${o.number}`,
    lines,
    `  Shipping — ${money(o.shipping_cents)}`,
    `Total (incl. VAT): ${money(o.total_cents)}`,
    "",
    "We will send it to:",
    `  ${o.customer_name}`,
    `  ${o.address_line}`,
    `  ${o.postal_code} ${o.city}, ${o.country}`,
    "",
    `Questions? Just reply to this email or write to ${process.env.SHOP_CONTACT_EMAIL ?? "us"}.`,
    "",
    `— ${shop.name}`,
  ].join("\n");
  try {
    await sendMail({ to: o.email, subject: `Your ${shop.name} order #${o.number}`, text });
    await db.query(`UPDATE orders SET confirmation_sent_at = now(), confirmation_error = NULL WHERE id = $1 AND confirmation_sent_at IS NULL`, [orderId]);
    logEvent("confirmation_sent", { order: orderId });
    return true;
  } catch (e) {
    await db.query(`UPDATE orders SET confirmation_attempts = confirmation_attempts + 1, confirmation_error = $2 WHERE id = $1`, [
      orderId,
      e instanceof Error ? e.message.slice(0, 200) : "send failed",
    ]);
    logEvent("confirmation_failed", { order: orderId });
    return false;
  }
}

/** Orders still waiting for their confirmation, for the daily retry. */
export async function retryUnsentConfirmations(db: Db): Promise<number> {
  const r = await db.query<{ id: string }>(
    `SELECT id FROM orders WHERE confirmation_sent_at IS NULL AND confirmation_attempts < $1 ORDER BY created_at`,
    [MAX_CONFIRMATION_ATTEMPTS],
  );
  let sent = 0;
  for (const o of r.rows) if (await sendOrderConfirmation(db, o.id)) sent++;
  return sent;
}
