import type { DatabaseSync } from "node:sqlite";
import { getBasket } from "./basket.ts";
import { orderTotals } from "./checkout.ts";
import type { CheckoutForm } from "./checkout.ts";
import { config } from "./config.ts";
import type { MailProvider } from "./mail.ts";
import { sendPending } from "./outbox.ts";
import type { PaymentProvider } from "./payment.ts";

export type PlaceResult =
  | { ok: true; orderId: number }
  | { ok: false; reason: "empty" | "payment" | "stock"; message: string };

/**
 * Pay for the basket and save the order.
 * 1. Charge through the payment interface. A failure touches nothing: no order, same stock, basket stays.
 * 2. In one transaction: take the stock (never below 0), save the order and its lines at today's prices,
 *    empty the basket. If the stock is gone by now, nothing is saved and the payment is given back.
 */
export async function placeOrder(
  db: DatabaseSync,
  payments: PaymentProvider,
  session: string,
  form: CheckoutForm,
  token?: string,
  mail?: MailProvider,
): Promise<PlaceResult> {
  const { lines } = getBasket(db, session);
  if (lines.length === 0) return { ok: false, reason: "empty", message: "Your basket is empty." };
  const totals = orderTotals(lines);

  const paid = await payments.charge({
    amountHellers: totals.totalHellers,
    currency: config.currency,
    reference: session,
    token,
  });
  if (!paid.ok) return { ok: false, reason: "payment", message: paid.reason };

  try {
    db.exec("BEGIN IMMEDIATE");
    const take = db.prepare("UPDATE products SET stock = stock - ? WHERE id = ? AND hidden = 0 AND stock >= ?");
    // A tea line takes the stock of its size only.
    const takeSize = db.prepare(
      `UPDATE product_sizes SET stock = stock - ?1 WHERE product_id = ?2 AND grams = ?3 AND stock >= ?1
         AND EXISTS (SELECT 1 FROM products WHERE id = ?2 AND hidden = 0)`,
    );
    for (const l of lines) {
      const taken = l.grams
        ? takeSize.run(l.quantity, l.productId, l.grams)
        : take.run(l.quantity, l.productId, l.quantity);
      if (Number(taken.changes) !== 1) {
        throw new StockGone(l.name);
      }
    }
    const order = db
      .prepare(
        `INSERT INTO orders (status, name, street, city, postcode, country, email,
                             items_hellers, shipping_hellers, total_hellers, payment_id)
         VALUES ('new', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        form.name,
        form.street,
        form.city,
        form.postcode,
        config.country,
        form.email,
        totals.itemsHellers,
        totals.shippingHellers,
        totals.totalHellers,
        paid.paymentId,
      );
    const orderId = Number(order.lastInsertRowid);
    const addLine = db.prepare(
      "INSERT INTO order_lines (order_id, product_id, name, grams, price_hellers, quantity) VALUES (?, ?, ?, ?, ?, ?)",
    );
    for (const l of lines) addLine.run(orderId, l.productId, l.name, l.grams, l.priceHellers, l.quantity);
    db.prepare("DELETE FROM basket_items WHERE session = ?").run(session);
    // The confirmation is queued in the same transaction as the order, so a paid order always has one.
    db.prepare("INSERT INTO outbox (order_id) VALUES (?)").run(orderId);
    db.exec("COMMIT");
    // A first try right away. If it fails the order stays and the queue tries again later (spec 004, A4).
    // The order is committed: nothing here may roll it back or refund it.
    if (mail) await sendPending(db, mail).catch((err) => console.error("mail queue failed", err));
    return { ok: true, orderId };
  } catch (err) {
    if (db.isTransaction) db.exec("ROLLBACK");
    await payments.refund(paid.paymentId);
    if (err instanceof StockGone) {
      return {
        ok: false,
        reason: "stock",
        message: `Sorry, ${err.product} was just sold out. You were not charged.`,
      };
    }
    throw err;
  }
}

class StockGone extends Error {
  product: string;
  constructor(product: string) {
    super(`stock gone: ${product}`);
    this.product = product;
  }
}

export type OrderRow = {
  id: number;
  createdAt: string;
  name: string;
  totalHellers: number;
  status: string;
};

/** Orders for the back office, newest first. `status` narrows the list to new or shipped orders. */
export function listOrders(db: DatabaseSync, status?: "new" | "shipped"): OrderRow[] {
  return db
    .prepare(
      `SELECT id, created_at AS createdAt, name, total_hellers AS totalHellers, status
       FROM orders WHERE (?1 IS NULL OR status = ?1) ORDER BY created_at DESC, id DESC`,
    )
    .all(status ?? null) as OrderRow[];
}

/** Mark an order as shipped. Only a new order changes; the date is kept on a second call. False when there is no such order. */
export function shipOrder(db: DatabaseSync, id: number): boolean {
  db.prepare(
    "UPDATE orders SET status = 'shipped', shipped_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND status = 'new'",
  ).run(id);
  return db.prepare("SELECT 1 FROM orders WHERE id = ?").get(id) !== undefined;
}

export type OrderDetail = OrderRow & {
  shippedAt: string | null;
  street: string;
  city: string;
  postcode: string;
  country: string;
  email: string;
  itemsHellers: number;
  shippingHellers: number;
  /** `grams` is the size of a tea; 0 for a teapot or cup. */
  lines: { name: string; grams: number; priceHellers: number; quantity: number }[];
};

/** One order with its lines, or undefined when there is none. */
export function getOrder(db: DatabaseSync, id: number): OrderDetail | undefined {
  const order = db
    .prepare(
      `SELECT id, created_at AS createdAt, name, total_hellers AS totalHellers, status,
              shipped_at AS shippedAt, street, city, postcode, country, email,
              items_hellers AS itemsHellers, shipping_hellers AS shippingHellers
       FROM orders WHERE id = ?`,
    )
    .get(id) as Omit<OrderDetail, "lines"> | undefined;
  if (!order) return undefined;
  const lines = db
    .prepare(
      "SELECT name, grams, price_hellers AS priceHellers, quantity FROM order_lines WHERE order_id = ? ORDER BY id",
    )
    .all(id) as OrderDetail["lines"];
  return { ...order, lines };
}
