import type { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { hasSizes, SIZES, type Grams, type Kind } from './products.ts';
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

/**
 * Schema step 14: each basket line holds a size (spec 005, A4). `grams` 0: a teapot or cup,
 * with no size. A tea line from before the upgrade becomes its 100 g size, where its old
 * price and stock went (spec 005, D1).
 */
export function addBasketSizes(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE basket_items_sized (
      id INTEGER PRIMARY KEY,
      basket_id TEXT NOT NULL,
      product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
      grams INTEGER NOT NULL DEFAULT 0 CHECK (grams IN (0, 50, 100, 250)),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      UNIQUE (basket_id, product_id, grams)
    ) STRICT;
    INSERT INTO basket_items_sized (id, basket_id, product_id, grams, quantity)
      SELECT b.id, b.basket_id, b.product_id, CASE p.kind WHEN 'teaware' THEN 0 ELSE 100 END, b.quantity
      FROM basket_items b JOIN products p ON p.id = b.product_id;
    DROP TABLE basket_items;
    ALTER TABLE basket_items_sized RENAME TO basket_items;
  `);
}

/** A size from a form. Empty: a teapot or cup, with no size. undefined: not a size we sell. */
export function sizeOfForm(value: string | null): Grams | null | undefined {
  if (value === null || value === '') return null;
  return SIZES.find((g) => String(g) === value);
}

export type BasketLine = {
  productId: number;
  /** null: a teapot or cup, with no size. */
  grams: Grams | null;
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
export type BasketFix = { name: string; grams: Grams | null; now: number };

/** `limit`: the amount was cut to the stock. `unavailable`: sold out, hidden, or no such product. */
export type AddResult = 'added' | 'limit' | 'unavailable';
export type SetResult = 'changed' | 'removed' | 'limit' | 'unavailable';

/** Price and stock of each basket line: from the size of a tea, or from a teapot or cup. */
const OFFER_COLUMNS = `p.hidden, p.kind,
  CASE WHEN b.grams = 0 THEN p.price ELSE s.price END AS price,
  CASE WHEN b.grams = 0 THEN p.stock ELSE s.stock END AS stock`;

/**
 * A tea is for sale only in a size that has a price, and a teapot or cup only with no size
 * (spec 005, A3). A hidden product is not for sale.
 */
function forSale(r: Record<string, unknown>, grams: Grams | null): { price: number; stock: number } | undefined {
  if (r.hidden === 1 || r.price === null || hasSizes(r.kind as Kind) !== (grams !== null)) return undefined;
  return { price: Number(r.price), stock: Number(r.stock) };
}

/** Stock of a product and size for sale. Hidden, no price, a wrong size, or no product: 0. */
function stockForSale(db: DatabaseSync, productId: number, grams: Grams | null): number {
  const row = db
    .prepare(
      `SELECT ${OFFER_COLUMNS}
       FROM (SELECT ? AS product_id, ? AS grams) b JOIN products p ON p.id = b.product_id
       LEFT JOIN product_sizes s ON s.product_id = p.id AND s.grams = b.grams`,
    )
    .get(productId, grams ?? 0);
  return (row && forSale(row, grams)?.stock) || 0;
}

function amountIn(db: DatabaseSync, basketId: string, productId: number, grams: Grams | null): number {
  const row = db
    .prepare('SELECT quantity FROM basket_items WHERE basket_id = ? AND product_id = ? AND grams = ?')
    .get(basketId, productId, grams ?? 0);
  return row ? Number(row.quantity) : 0;
}

function store(db: DatabaseSync, basketId: string, productId: number, grams: Grams | null, quantity: number): void {
  db.prepare(
    `INSERT INTO basket_items (basket_id, product_id, grams, quantity) VALUES (?, ?, ?, ?)
     ON CONFLICT (basket_id, product_id, grams) DO UPDATE SET quantity = excluded.quantity`,
  ).run(basketId, productId, grams ?? 0, quantity);
}

/** Removes the line of a product and size. `grams` null: a teapot or cup. */
export function removeFromBasket(db: DatabaseSync, basketId: string, productId: number, grams: Grams | null): void {
  db.prepare('DELETE FROM basket_items WHERE basket_id = ? AND product_id = ? AND grams = ?').run(
    basketId,
    productId,
    grams ?? 0,
  );
}

/** Adds `amount` pieces of a product and size, but never more than the stock of that size. */
export function addToBasket(
  db: DatabaseSync,
  basketId: string,
  productId: number,
  grams: Grams | null,
  amount = 1,
): AddResult {
  return transaction(db, () => {
    const stock = stockForSale(db, productId, grams);
    if (stock === 0) return 'unavailable';
    const wanted = amountIn(db, basketId, productId, grams) + amount;
    store(db, basketId, productId, grams, Math.min(wanted, stock));
    return wanted > stock ? 'limit' : 'added';
  });
}

/** Sets the amount of a line. 0 removes it. More than the stock of the size gives the stock. */
export function setAmount(
  db: DatabaseSync,
  basketId: string,
  productId: number,
  grams: Grams | null,
  amount: number,
): SetResult {
  return transaction(db, () => {
    if (amount === 0) {
      removeFromBasket(db, basketId, productId, grams);
      return 'removed';
    }
    const stock = stockForSale(db, productId, grams);
    if (stock === 0) return 'unavailable';
    store(db, basketId, productId, grams, Math.min(amount, stock));
    return amount > stock ? 'limit' : 'changed';
  });
}

/**
 * The lines of a basket, in the order they were added. A line whose size is sold out or
 * has no price, or whose product is hidden now, is removed. A line above the stock of its
 * size is cut to it. `fixes` says which.
 */
export function readBasket(db: DatabaseSync, basketId: string): { lines: BasketLine[]; fixes: BasketFix[] } {
  return transaction(db, () => {
    const rows = db
      .prepare(
        `SELECT b.product_id, b.grams, b.quantity, p.name, ${OFFER_COLUMNS}
         FROM basket_items b JOIN products p ON p.id = b.product_id
         LEFT JOIN product_sizes s ON s.product_id = b.product_id AND s.grams = b.grams
         WHERE b.basket_id = ? ORDER BY b.id`,
      )
      .all(basketId);
    const lines: BasketLine[] = [];
    const fixes: BasketFix[] = [];
    for (const r of rows) {
      const productId = Number(r.product_id);
      const grams = r.grams === 0 ? null : (Number(r.grams) as Grams);
      const name = String(r.name);
      const offer = forSale(r, grams);
      let quantity = Number(r.quantity);
      if (!offer || offer.stock === 0) {
        removeFromBasket(db, basketId, productId, grams);
        fixes.push({ name, grams, now: 0 });
        continue;
      }
      if (quantity > offer.stock) {
        quantity = offer.stock;
        store(db, basketId, productId, grams, quantity);
        fixes.push({ name, grams, now: quantity });
      }
      const { price, stock } = offer;
      lines.push({ productId, grams, name, price, quantity, stock, lineTotal: price * quantity });
    }
    return { lines, fixes };
  });
}
