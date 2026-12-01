import type { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import type { ShippingRule } from './settings.ts';
import { transaction } from './transaction.ts';

/** The cookie holds only the random id of the basket (spec 002, D7). */
export const BASKET_COOKIE = 'kb_basket';
const BASKET_ID = /^[A-Za-z0-9_-]{22}$/;

/** A new basket id: 128 random bits. */
export function newBasketId(): string {
  return randomBytes(16).toString('base64url');
}

export function isBasketId(value: string | undefined): value is string {
  return value !== undefined && BASKET_ID.test(value);
}

/** 400 days, the most that Chrome keeps a cookie (spec 002, D14). */
export const BASKET_COOKIE_SECONDS = 400 * 24 * 60 * 60;

/** The Set-Cookie value for a basket. Each visit to a store page sends it again. */
export function basketCookie(basketId: string): string {
  return `${BASKET_COOKIE}=${basketId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${BASKET_COOKIE_SECONDS}`;
}

/** Schema step 2: the lines of each visitor's basket. */
export function createBasketTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE basket_items (
      id INTEGER PRIMARY KEY,
      basket_id TEXT NOT NULL,
      product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      UNIQUE (basket_id, product_id)
    ) STRICT
  `);
}

export type BasketLine = {
  productId: number;
  name: string;
  price: number;
  quantity: number;
  stock: number;
  lineTotal: number;
};

export type Totals = { subtotal: number; shipping: number; total: number };

/**
 * One flat shipping charge for each order (spec 002, D3). It is 0 when the goods cost more
 * than the free-shipping limit. The shipping charge does not count (spec 002, D19 to D21).
 */
export function totalsOf(lines: BasketLine[], rule: ShippingRule): Totals {
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const shipping = rule.freeOver !== null && subtotal > rule.freeOver ? 0 : rule.charge;
  return { subtotal, shipping, total: subtotal + shipping };
}

/** A line the basket changed because the stock dropped or the product was hidden. `now` 0: removed. */
export type BasketFix = { name: string; now: number };

/** `limit`: the amount was cut to the stock. `unavailable`: sold out, hidden, or no such product. */
export type AddResult = 'added' | 'limit' | 'unavailable';
export type SetResult = 'changed' | 'removed' | 'limit' | 'unavailable';

/** Stock of a product for sale. A hidden product, or no product, gives 0. */
function stockForSale(db: DatabaseSync, productId: number): number {
  const row = db.prepare('SELECT stock FROM products WHERE id = ? AND hidden = 0').get(productId);
  return row ? Number(row.stock) : 0;
}

function amountIn(db: DatabaseSync, basketId: string, productId: number): number {
  const row = db
    .prepare('SELECT quantity FROM basket_items WHERE basket_id = ? AND product_id = ?')
    .get(basketId, productId);
  return row ? Number(row.quantity) : 0;
}

function store(db: DatabaseSync, basketId: string, productId: number, quantity: number): void {
  db.prepare(
    `INSERT INTO basket_items (basket_id, product_id, quantity) VALUES (?, ?, ?)
     ON CONFLICT (basket_id, product_id) DO UPDATE SET quantity = excluded.quantity`,
  ).run(basketId, productId, quantity);
}

export function removeFromBasket(db: DatabaseSync, basketId: string, productId: number): void {
  db.prepare('DELETE FROM basket_items WHERE basket_id = ? AND product_id = ?').run(basketId, productId);
}

/** Adds `amount` pieces, but never more than the stock. */
export function addToBasket(db: DatabaseSync, basketId: string, productId: number, amount = 1): AddResult {
  return transaction(db, () => {
    const stock = stockForSale(db, productId);
    if (stock === 0) return 'unavailable';
    const wanted = amountIn(db, basketId, productId) + amount;
    store(db, basketId, productId, Math.min(wanted, stock));
    return wanted > stock ? 'limit' : 'added';
  });
}

/** Sets the amount of a line. 0 removes it. More than the stock gives the stock. */
export function setAmount(db: DatabaseSync, basketId: string, productId: number, amount: number): SetResult {
  return transaction(db, () => {
    if (amount === 0) {
      removeFromBasket(db, basketId, productId);
      return 'removed';
    }
    const stock = stockForSale(db, productId);
    if (stock === 0) return 'unavailable';
    store(db, basketId, productId, Math.min(amount, stock));
    return amount > stock ? 'limit' : 'changed';
  });
}

/**
 * The lines of a basket, in the order they were added. A line whose product is sold out
 * or hidden now is removed, and a line above the stock is cut to it. `fixes` says which.
 */
export function readBasket(db: DatabaseSync, basketId: string): { lines: BasketLine[]; fixes: BasketFix[] } {
  return transaction(db, () => {
    const rows = db
      .prepare(
        `SELECT b.product_id, b.quantity, p.name, p.price, p.stock, p.hidden
         FROM basket_items b JOIN products p ON p.id = b.product_id
         WHERE b.basket_id = ? ORDER BY b.id`,
      )
      .all(basketId);
    const lines: BasketLine[] = [];
    const fixes: BasketFix[] = [];
    for (const r of rows) {
      const productId = Number(r.product_id);
      const name = String(r.name);
      const price = Number(r.price);
      const stock = r.hidden === 1 ? 0 : Number(r.stock);
      let quantity = Number(r.quantity);
      if (stock === 0) {
        removeFromBasket(db, basketId, productId);
        fixes.push({ name, now: 0 });
        continue;
      }
      if (quantity > stock) {
        quantity = stock;
        store(db, basketId, productId, quantity);
        fixes.push({ name, now: quantity });
      }
      lines.push({ productId, name, price, quantity, stock, lineTotal: price * quantity });
    }
    return { lines, fixes };
  });
}
