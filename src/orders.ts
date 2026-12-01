import type { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import type { BasketLine, Totals } from './basket.ts';
import type { CheckoutValues } from './checkout.ts';
import { transaction } from './transaction.ts';

/**
 * Schema step 4: orders and their lines. An order starts as `pending` when its payment
 * starts. Each line keeps a copy of the product name and price (spec 002, A9).
 */
export function createOrderTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'failed')),
      number TEXT UNIQUE,
      basket_id TEXT NOT NULL,
      name TEXT NOT NULL,
      street TEXT NOT NULL,
      city TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      email TEXT NOT NULL,
      subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
      shipping INTEGER NOT NULL CHECK (shipping >= 0),
      total INTEGER NOT NULL CHECK (total >= 0),
      payment_provider TEXT NOT NULL,
      payment_id TEXT,
      created_at TEXT NOT NULL,
      paid_at TEXT,
      CHECK ((status = 'paid') = (number IS NOT NULL))
    ) STRICT;
    CREATE TABLE order_items (
      id INTEGER PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products (id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      quantity INTEGER NOT NULL CHECK (quantity > 0)
    ) STRICT;
    CREATE INDEX order_items_by_order ON order_items (order_id);
  `);
}

export type NewOrder = {
  basketId: string;
  address: CheckoutValues;
  lines: BasketLine[];
  totals: Totals;
  provider: string;
};

/** Saves an order that waits for its payment, with a copy of each line. */
export function createPendingOrder(db: DatabaseSync, o: NewOrder): { id: number; token: string } {
  const token = randomBytes(16).toString('base64url');
  return transaction(db, () => {
    const a = o.address;
    const result = db
      .prepare(
        `INSERT INTO orders (token, status, basket_id, name, street, city, postal_code, email,
                             subtotal, shipping, total, payment_provider, created_at)
         VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        token,
        o.basketId,
        a.name,
        a.street,
        a.city,
        a.postalCode,
        a.email,
        o.totals.subtotal,
        o.totals.shipping,
        o.totals.total,
        o.provider,
        new Date().toISOString(),
      );
    const id = Number(result.lastInsertRowid);
    const line = db.prepare(
      'INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (?, ?, ?, ?, ?)',
    );
    for (const l of o.lines) line.run(id, l.productId, l.name, l.price, l.quantity);
    return { id, token };
  });
}

export function setPaymentId(db: DatabaseSync, orderId: number, paymentId: string): void {
  db.prepare('UPDATE orders SET payment_id = ? WHERE id = ?').run(paymentId, orderId);
}

/** A pending order whose payment did not go through. A paid order never changes back. */
export function endUnpaid(db: DatabaseSync, orderId: number, status: 'cancelled' | 'failed'): void {
  db.prepare("UPDATE orders SET status = ? WHERE id = ? AND status = 'pending'").run(status, orderId);
}
