import type { Db } from "@/modules/platform/db";
import { shop } from "@/modules/platform/config";
import { logEvent } from "@/modules/platform/log";
import { notifyOwners } from "@/modules/platform/mail";
import type { PaymentProvider, ProviderEvent } from "@/modules/platform/payment";
import { sendOrderConfirmation } from "@/modules/orders/confirmation";
import { createPaidOrder } from "@/modules/orders/create";
import { priceBasket, type BasketItem } from "./basket";
import { shippingCents } from "./shipping";

export const HOLD_MINUTES = 30; // the provider's minimum session expiry (decision 2026-12-02)

export class CheckoutError extends Error {}

export interface CustomerInput {
  name: string;
  email: string;
  addressLine: string;
  postalCode: string;
  city: string;
  country: string;
}

export function validateCustomer(c: CustomerInput): CustomerInput {
  const clean = {
    name: c.name.trim(),
    email: c.email.trim(),
    addressLine: c.addressLine.trim(),
    postalCode: c.postalCode.trim(),
    city: c.city.trim(),
    country: c.country.trim().toUpperCase(),
  };
  for (const [k, v] of Object.entries(clean)) {
    if (!v) throw new CheckoutError("Please fill in every field.");
    if (v.length > 200) throw new CheckoutError(`The ${k} is too long.`);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) throw new CheckoutError("Please enter a valid email address.");
  if (clean.country !== shop.country) throw new CheckoutError(`Sorry, we only ship within ${shop.country}.`);
  return clean;
}

export async function quote(db: Db, items: BasketItem[]) {
  const basket = await priceBasket(db, items);
  const shipping = basket.lines.length ? shippingCents(basket.subtotal_cents) : 0;
  return { ...basket, shipping_cents: shipping, total_cents: basket.subtotal_cents + shipping };
}

/** Reserve stock, store the checkout, then send the customer to the provider's hosted page (AD-4, AD-6). */
export async function startCheckout(
  db: Db,
  provider: PaymentProvider,
  items: BasketItem[],
  customerInput: CustomerInput,
  urls: { success: (checkoutId: string) => string; cancel: (checkoutId: string) => string },
): Promise<{ checkoutId: string; url: string }> {
  const customer = validateCustomer(customerInput);
  const expiresAt = new Date(Date.now() + HOLD_MINUTES * 60_000);

  // Amounts come from stored prices and the shipping rule, never from the browser.
  const checkoutId = await db.tx(async (t) => {
    const q = await quote(t, items);
    if (!q.lines.length) throw new CheckoutError("Your basket is empty.");
    if (q.lines.length < items.length) throw new CheckoutError("Some items in your basket are no longer available.");
    const ordered = [...q.lines].sort((a, b) => a.variant_id.localeCompare(b.variant_id)); // stable lock order
    const c = await t.query<{ id: string }>(
      `INSERT INTO checkout (customer_name, email, address_line, postal_code, city, country, currency, shipping_cents, total_cents, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [customer.name, customer.email, customer.addressLine, customer.postalCode, customer.city, customer.country,
       shop.currency, q.shipping_cents, q.total_cents, expiresAt.toISOString()],
    );
    const id = c.rows[0].id;
    for (const l of ordered) {
      // Row lock makes "check available, then hold" atomic: the last unit goes to exactly one customer.
      const v = await t.query<{ stock: number }>(`SELECT stock FROM variant WHERE id = $1 AND hidden = false FOR UPDATE`, [l.variant_id]);
      const held = (
        await t.query<{ held: number }>(
          `SELECT COALESCE(SUM(quantity),0)::int AS held FROM reservation WHERE variant_id = $1 AND status = 'held' AND expires_at > now()`,
          [l.variant_id],
        )
      ).rows[0].held;
      if (!v.rows.length || v.rows[0].stock - held < l.quantity) {
        throw new CheckoutError(`Sorry, ${l.label ? `${l.name} (${l.label})` : l.name} is no longer available in that quantity.`);
      }
      await t.query(`INSERT INTO reservation (variant_id, quantity, checkout_ref, expires_at) VALUES ($1,$2,$3,$4)`, [
        l.variant_id, l.quantity, id, expiresAt.toISOString(),
      ]);
      await t.query(
        `INSERT INTO checkout_line (checkout_id, variant_id, product_name, variant_label, unit_price_cents, quantity) VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, l.variant_id, l.name, l.label, l.price_cents, l.quantity],
      );
    }
    return id;
  });
  logEvent("checkout_started", { checkout: checkoutId });

  try {
    const q = await db.query<{ product_name: string; variant_label: string; unit_price_cents: number; quantity: number; shipping_cents: number; total_cents: number }>(
      `SELECT l.product_name, l.variant_label, l.unit_price_cents, l.quantity, c.shipping_cents, c.total_cents
       FROM checkout_line l JOIN checkout c ON c.id = l.checkout_id WHERE c.id = $1`,
      [checkoutId],
    );
    const session = await provider.createSession({
      checkoutId,
      lines: q.rows.map((r) => ({ name: r.variant_label ? `${r.product_name} (${r.variant_label})` : r.product_name, unitCents: r.unit_price_cents, quantity: r.quantity })),
      shippingCents: q.rows[0].shipping_cents,
      currency: shop.currency,
      email: customer.email,
      expiresAt,
      successUrl: urls.success(checkoutId),
      cancelUrl: urls.cancel(checkoutId),
    });
    await db.query(`UPDATE checkout SET provider_session_id = $2 WHERE id = $1`, [checkoutId, session.id]);
    return { checkoutId, url: session.url };
  } catch (e) {
    await closeCheckout(db, checkoutId, "cancelled");
    logEvent("checkout_provider_failed", { checkout: checkoutId });
    throw new CheckoutError("We could not start the payment. Please try again in a moment.");
  }
}

/** Release held stock and close an open checkout; no-op when it is already closed. */
async function closeCheckout(db: Db, checkoutId: string, status: "expired" | "cancelled"): Promise<boolean> {
  return db.tx(async (t) => {
    const r = await t.query(`UPDATE checkout SET status = $2 WHERE id = $1 AND status = 'open' RETURNING id`, [checkoutId, status]);
    if (!r.rows.length) return false;
    await t.query(`UPDATE reservation SET status = 'released' WHERE checkout_ref = $1 AND status = 'held'`, [checkoutId]);
    return true;
  });
}

export const cancelCheckout = (db: Db, checkoutId: string) => closeCheckout(db, checkoutId, "cancelled");

/** Close open checkouts whose hold has run out (also run by the daily job). */
export async function expireOpenCheckouts(db: Db): Promise<number> {
  const open = await db.query<{ id: string }>(`SELECT id FROM checkout WHERE status = 'open' AND expires_at < now()`);
  let n = 0;
  for (const c of open.rows) {
    if (await closeCheckout(db, c.id, "expired")) {
      n++;
      logEvent("checkout_expired", { checkout: c.id });
    }
  }
  return n;
}

export type WebhookResult =
  | { result: "created"; orderId: string }
  | { result: "duplicate"; orderId: string }
  | { result: "flagged"; reason: string }
  | { result: "expired" | "ignored" | "unknown" };

/** The only path that creates orders: a verified provider event (AD-3). Safe to call twice with the same event. */
export async function processProviderEvent(db: Db, event: ProviderEvent): Promise<WebhookResult> {
  if (event.kind === "ignored") return { result: "ignored" };
  if (event.kind === "expired") {
    const closed = await closeCheckout(db, event.checkoutId, "expired");
    if (closed) logEvent("checkout_expired", { checkout: event.checkoutId });
    return { result: "expired" };
  }

  type Row = { status: string; country: string; total_cents: number };
  const out = await db.tx(async (t): Promise<WebhookResult> => {
    if (!/^[0-9a-f-]{36}$/.test(event.checkoutId)) return { result: "unknown" };
    const c = (await t.query<Row>(`SELECT status, country, total_cents FROM checkout WHERE id = $1 FOR UPDATE`, [event.checkoutId])).rows[0];
    if (!c) return { result: "unknown" };

    const prior = await t.query<{ id: string }>(`SELECT id FROM orders WHERE provider_session_id = $1`, [event.sessionId]);
    if (prior.rows.length) return { result: "duplicate", orderId: prior.rows[0].id };

    // Defence in depth: the form already refused foreign addresses; recheck what was stored and what was charged.
    const problem =
      c.country !== shop.country ? "address outside the home country" : event.amountCents !== c.total_cents ? "amount differs from the checkout" : null;
    if (problem) {
      await t.query(`UPDATE checkout SET status = 'flagged' WHERE id = $1`, [event.checkoutId]);
      await t.query(`UPDATE reservation SET status = 'released' WHERE checkout_ref = $1 AND status = 'held'`, [event.checkoutId]);
      return { result: "flagged", reason: problem };
    }

    const { orderId, created } = await createPaidOrder(t, event.checkoutId, event.sessionId);
    if (!created) return { result: "duplicate", orderId };
    await t.query(`UPDATE checkout SET status = 'paid' WHERE id = $1`, [event.checkoutId]);
    await t.query(`UPDATE reservation SET status = 'committed' WHERE checkout_ref = $1 AND status = 'held'`, [event.checkoutId]);
    await t.query(
      `UPDATE variant v SET stock = GREATEST(v.stock - l.quantity, 0)
       FROM checkout_line l WHERE l.checkout_id = $1 AND l.variant_id = v.id`,
      [event.checkoutId],
    );
    return { result: "created", orderId };
  });

  if (out.result === "created") {
    logEvent("checkout_paid", { checkout: event.checkoutId, order: out.orderId });
    // After the commit; a failed send is recorded and retried daily, never undoing the order (AD-7).
    await sendOrderConfirmation(db, out.orderId).catch(() => undefined);
  }
  if (out.result === "flagged") {
    logEvent("checkout_flagged", { checkout: event.checkoutId, reason: out.reason });
    await notifyOwners(
      "A payment needs your attention",
      `A payment came in for checkout ${event.checkoutId} but no order was made: ${out.reason}.\nProvider session: ${event.sessionId}. Please check it in the payment provider's dashboard and refund or handle it by hand.`,
    );
  }
  return out;
}

export async function getCheckoutState(
  db: Db,
  checkoutId: string,
): Promise<{ status: string; orderNumber: number | null } | null> {
  if (!/^[0-9a-f-]{36}$/.test(checkoutId)) return null;
  const r = await db.query<{ status: string; number: number | null }>(
    `SELECT c.status, o.number FROM checkout c LEFT JOIN orders o ON o.provider_session_id = c.provider_session_id WHERE c.id = $1`,
    [checkoutId],
  );
  return r.rows[0] ? { status: r.rows[0].status, orderNumber: r.rows[0].number } : null;
}
