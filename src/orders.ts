import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import type { BasketLine, Totals } from './basket.ts';
import type { CheckoutValues } from './checkout.ts';
import type { Grams } from './products.ts';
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
      'INSERT INTO order_items (order_id, product_id, grams, name, price, quantity) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const l of o.lines) line.run(id, l.productId, l.grams, l.name, l.price, l.quantity);
    return { id, token };
  });
}

export function setPaymentId(db: DatabaseSync, orderId: number, paymentId: string): void {
  db.prepare('UPDATE orders SET payment_id = ? WHERE id = ?').run(paymentId, orderId);
}

export type OrderStatus = 'pending' | 'paid' | 'cancelled' | 'failed';

export type Order = {
  id: number;
  token: string;
  status: OrderStatus;
  /** Set when the order is paid, for example "2026-0007". */
  number: string | null;
  basketId: string;
  name: string;
  street: string;
  city: string;
  postalCode: string;
  email: string;
  subtotal: number;
  shipping: number;
  total: number;
  paymentId: string | null;
  createdAt: string;
  paidAt: string | null;
  /** Set when the owners mark the order as shipped (spec 004, A3). */
  shippedAt: string | null;
  /** `grams` null: a teapot or cup, or a line from before sizes (spec 005, A7). */
  items: { productId: number | null; grams: Grams | null; name: string; price: number; quantity: number }[];
};

/** An order with its lines, found by its token. */
export function readOrder(db: DatabaseSync, token: string): Order | undefined {
  return orderOf(db, db.prepare('SELECT * FROM orders WHERE token = ?').get(token));
}

/** A paid order with its lines, found by its number. Any other order gives undefined. */
export function readPaidOrder(db: DatabaseSync, number: string): Order | undefined {
  return orderOf(db, db.prepare("SELECT * FROM orders WHERE number = ? AND status = 'paid'").get(number));
}

function orderOf(db: DatabaseSync, r: Record<string, SQLOutputValue> | undefined): Order | undefined {
  if (!r) return undefined;
  const items = db
    .prepare('SELECT product_id, grams, name, price, quantity FROM order_items WHERE order_id = ? ORDER BY id')
    .all(r.id as number)
    .map((i) => ({
      productId: i.product_id === null ? null : Number(i.product_id),
      grams: i.grams === null ? null : (Number(i.grams) as Grams),
      name: String(i.name),
      price: Number(i.price),
      quantity: Number(i.quantity),
    }));
  return {
    id: Number(r.id),
    token: String(r.token),
    status: r.status as OrderStatus,
    number: r.number === null ? null : String(r.number),
    basketId: String(r.basket_id),
    name: String(r.name),
    street: String(r.street),
    city: String(r.city),
    postalCode: String(r.postal_code),
    email: String(r.email),
    subtotal: Number(r.subtotal),
    shipping: Number(r.shipping),
    total: Number(r.total),
    paymentId: r.payment_id === null ? null : String(r.payment_id),
    createdAt: String(r.created_at),
    paidAt: r.paid_at === null ? null : String(r.paid_at),
    shippedAt: r.shipped_at === null ? null : String(r.shipped_at),
    items,
  };
}

const pragueYear = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Prague', year: 'numeric' });

/** The next order number of the year, for example "2026-0007". */
function nextNumber(db: DatabaseSync, now: Date): string {
  const year = pragueYear.format(now);
  const row = db.prepare("SELECT count(*) AS n FROM orders WHERE number LIKE ? || '-%'").get(year);
  return `${year}-${String(Number(row?.n ?? 0) + 1).padStart(4, '0')}`;
}

/**
 * Marks a pending order as paid, in one transaction: it gets its number, the stock goes
 * down by the ordered amounts (never below 0), and the basket empties. An order that is
 * already paid does not change, so the same result twice gives one paid order.
 * `justPaid` is true only the first time.
 */
export function markPaid(db: DatabaseSync, orderId: number, now = new Date()): { number: string | null; justPaid: boolean } {
  return transaction(db, () => {
    const row = db.prepare('SELECT status, number, basket_id FROM orders WHERE id = ?').get(orderId);
    if (!row || row.status !== 'pending') {
      return { number: row && row.number !== null ? String(row.number) : null, justPaid: false };
    }
    const number = nextNumber(db, now);
    db.prepare("UPDATE orders SET status = 'paid', number = ?, paid_at = ? WHERE id = ?").run(
      number,
      now.toISOString(),
      orderId,
    );
    takeStock(db, orderId);
    db.prepare('DELETE FROM basket_items WHERE basket_id = ?').run(String(row.basket_id));
    return { number, justPaid: true };
  });
}

/**
 * The stock of each ordered size goes down, on its own (spec 005, A5). A teapot or cup
 * takes its one stock. A tea line from before sizes takes the 100 g size (spec 005, D1).
 * Stock never goes below 0.
 */
function takeStock(db: DatabaseSync, orderId: number): void {
  const lines = db
    .prepare(
      `SELECT i.product_id, i.grams, i.quantity, p.kind FROM order_items i
       JOIN products p ON p.id = i.product_id WHERE i.order_id = ?`,
    )
    .all(orderId);
  const fromSize = db.prepare(
    'UPDATE product_sizes SET stock = max(stock - ?, 0) WHERE product_id = ? AND grams = ?',
  );
  const fromProduct = db.prepare('UPDATE products SET stock = max(stock - ?, 0) WHERE id = ?');
  for (const l of lines) {
    const quantity = Number(l.quantity);
    const productId = Number(l.product_id);
    if (l.kind === 'teaware') fromProduct.run(quantity, productId);
    else fromSize.run(quantity, productId, l.grams === null ? 100 : Number(l.grams));
  }
}

/**
 * Schema step 15: each order line keeps the size of a tea (spec 005, A4). Lines from
 * before the upgrade keep no size, so they show as they did (spec 005, A7).
 */
export function addOrderSizes(db: DatabaseSync): void {
  db.exec('ALTER TABLE order_items ADD COLUMN grams INTEGER CHECK (grams IS NULL OR grams IN (50, 100, 250))');
}

/**
 * Schema step 10: the date an order was shipped (spec 004, A3). A paid order with no
 * date is new; with a date it is shipped. Only a paid order can be shipped.
 */
export function addShippedAt(db: DatabaseSync): void {
  db.exec("ALTER TABLE orders ADD COLUMN shipped_at TEXT CHECK (shipped_at IS NULL OR status = 'paid')");
}

/** One row of the back office order list. */
export type OrderRow = { number: string; paidAt: string; name: string; total: number; shippedAt: string | null };

/**
 * The paid orders for the back office (spec 004, A1 and D1). New orders come first, then
 * the shipped ones. In each group, the newest paid order comes first.
 */
export function paidOrders(db: DatabaseSync): OrderRow[] {
  return db
    .prepare(
      `SELECT number, paid_at, name, total, shipped_at FROM orders WHERE status = 'paid'
       ORDER BY shipped_at IS NOT NULL, paid_at DESC, id DESC`,
    )
    .all()
    .map((r) => ({
      number: String(r.number),
      paidAt: String(r.paid_at),
      name: String(r.name),
      total: Number(r.total),
      shippedAt: r.shipped_at === null ? null : String(r.shipped_at),
    }));
}

/**
 * The "shipped" button: a new paid order becomes shipped, and keeps the date (spec 004, A3). It works
 * once: a shipped order keeps its first date. Returns false if there is no such paid order.
 */
export function markShipped(db: DatabaseSync, number: string, now = new Date()): boolean {
  db.prepare("UPDATE orders SET shipped_at = ? WHERE number = ? AND status = 'paid' AND shipped_at IS NULL").run(
    now.toISOString(),
    number,
  );
  return db.prepare("SELECT 1 FROM orders WHERE number = ? AND status = 'paid'").get(number) !== undefined;
}

/** A pending order whose payment did not go through. A paid order never changes back. */
export function endUnpaid(db: DatabaseSync, orderId: number, status: 'cancelled' | 'failed'): void {
  db.prepare("UPDATE orders SET status = ? WHERE id = ? AND status = 'pending'").run(status, orderId);
}
