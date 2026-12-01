import type { Database } from './db.ts';

/**
 * The basket: product id → the amount the visitor asked for, in the order the
 * visitor put the products in. It lives in a cookie in the visitor's browser,
 * so the store keeps nothing for a visitor. The cookie holds no prices: every
 * price and every stock number comes from the database, on every request.
 */
export type Basket = ReadonlyMap<number, number>;

/** The most of one product that one basket holds. */
export const MAX_QUANTITY = 99;

export const EMPTY_BASKET: Basket = new Map();

/** A product, as the basket needs it. */
type BasketProduct = {
  id: number;
  slug: string;
  name: string;
  priceCents: number;
  stock: number;
  photoId: number | null;
};

/** One line of the basket, checked against the database. */
export type BasketLine = {
  productId: number;
  slug: string;
  name: string;
  photoId: number | null;
  priceCents: number;
  /** The amount the visitor asked for. */
  wanted: number;
  /**
   * The amount that the basket counts: the wanted amount, but not more than
   * we have. 0 means the product is out of stock now.
   */
  quantity: number;
  /** quantity × priceCents. */
  totalCents: number;
  /** False when the line already holds all we have, or MAX_QUANTITY. */
  canAddMore: boolean;
};

export type PricedBasket = {
  lines: BasketLine[];
  /** How many things the total counts. */
  count: number;
  /** The sum of the lines, with no shipping. */
  totalCents: number;
};

// The cookie value: "id:amount" pairs, joined with "|". For example "4:2|11:1".
const PAIR = /^(\d{1,9}):(\d{1,3})$/;

/** Reads the basket from the cookie value. It skips every part that is not valid. */
export function parseBasket(value: string | undefined): Basket {
  const basket = new Map<number, number>();
  for (const part of value?.split('|') ?? []) {
    const match = PAIR.exec(part);
    if (!match) continue;
    const id = Number(match[1]);
    const amount = Number(match[2]);
    if (id < 1 || amount < 1) continue;
    basket.set(id, Math.min(MAX_QUANTITY, (basket.get(id) ?? 0) + amount));
  }
  return basket;
}

/** Writes the basket as a cookie value. An empty basket is "". */
export function formatBasket(basket: Basket): string {
  return [...basket].map(([id, amount]) => `${id}:${amount}`).join('|');
}

/**
 * Puts one more of a product in the basket. Nothing changes if the product is
 * out of stock, or if the basket already holds all we have of it.
 */
export function addOne(basket: Basket, product: { id: number; stock: number }): Basket {
  const amount = (basket.get(product.id) ?? 0) + 1;
  if (amount > product.stock || amount > MAX_QUANTITY) return basket;
  return new Map(basket).set(product.id, amount);
}

/**
 * Sets the amount of a product that is already in the basket. 0 takes it out.
 * A product that is not in the basket stays out: only addOne puts one in,
 * because only addOne checks the stock.
 */
export function setQuantity(basket: Basket, productId: number, amount: number): Basket {
  if (!basket.has(productId)) return basket;
  if (amount <= 0) return removeLine(basket, productId);
  return new Map(basket).set(productId, Math.min(amount, MAX_QUANTITY));
}

export function removeLine(basket: Basket, productId: number): Basket {
  if (!basket.has(productId)) return basket;
  const next = new Map(basket);
  next.delete(productId);
  return next;
}

/**
 * Checks the basket against the database. A product that is no longer in the
 * store drops out. A line never counts more than we have in stock, and a line
 * that is out of stock now stays, but counts 0.
 */
export function priceBasket(db: Database, basket: Basket): PricedBasket {
  const products = findProducts(db, [...basket.keys()]);
  const lines: BasketLine[] = [];
  for (const [productId, wanted] of basket) {
    const product = products.get(productId);
    if (!product) continue;
    const quantity = Math.min(wanted, product.stock);
    lines.push({
      productId,
      slug: product.slug,
      name: product.name,
      photoId: product.photoId,
      priceCents: product.priceCents,
      wanted,
      quantity,
      totalCents: quantity * product.priceCents,
      canAddMore: wanted < Math.min(product.stock, MAX_QUANTITY),
    });
  }
  return {
    lines,
    count: lines.reduce((sum, line) => sum + line.quantity, 0),
    totalCents: lines.reduce((sum, line) => sum + line.totalCents, 0),
  };
}

/** The basket again, with only the products that are still in the store. */
export function basketOf(priced: PricedBasket): Basket {
  return new Map(priced.lines.map((line) => [line.productId, line.wanted]));
}

export function findProduct(db: Database, id: number): BasketProduct | undefined {
  return findProducts(db, [id]).get(id);
}

function findProducts(db: Database, ids: number[]): Map<number, BasketProduct> {
  if (ids.length === 0) return new Map();
  const rows = db
    .prepare(
      `SELECT id, slug, name, price_cents, stock, photo_id
         FROM products
        WHERE id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids)) as {
    id: number;
    slug: string;
    name: string;
    price_cents: number;
    stock: number;
    photo_id: number | null;
  }[];
  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        slug: row.slug,
        name: row.name,
        priceCents: row.price_cents,
        stock: row.stock,
        photoId: row.photo_id,
      },
    ]),
  );
}
