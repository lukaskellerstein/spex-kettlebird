import type { Product } from './catalog.ts';

/**
 * The basket lives in a cookie in the visitor's browser, because the store
 * has no accounts. The cookie holds product ids and amounts only, for example
 * "12:2|5:1". Names, prices and stock always come fresh from the database, so
 * an edited cookie cannot change a price.
 */
export const BASKET_COOKIE = 'basket';

/**
 * A basket stays 2 hours after its last change. Placing an order empties it
 * (003). EU rules let a basket cookie skip the consent step only if it lives
 * no longer than a couple of hours, and the store has no consent step.
 */
export const BASKET_MAX_AGE_SECONDS = 2 * 60 * 60;

/** More lines than a real basket needs. It keeps the cookie small. */
export const MAX_LINES = 50;

export type BasketLine = { productId: number; quantity: number };

/** What the visitor put in, in the order they put it in. */
export type Basket = readonly BasketLine[];

export type PricedLine = {
  product: Product;
  /** What the visitor asked for. */
  quantity: number;
  /** What we can sell now: the quantity, but never more than the stock. */
  available: number;
  /** price × available, in hundredths. */
  lineTotal: number;
};

export type PricedBasket = {
  lines: PricedLine[];
  /** How many items the total counts. */
  count: number;
  /** Sum of the line totals, in hundredths. Shipping is not in it. */
  total: number;
};

/** Reads the cookie value. Leaves out every part it does not understand. */
export function parseBasket(value: string | undefined): Basket {
  const lines: BasketLine[] = [];
  for (const part of (value ?? '').split('|')) {
    const match = /^(\d{1,9}):(\d{1,4})$/.exec(part);
    if (!match) continue;
    const productId = Number(match[1]);
    const quantity = Number(match[2]);
    if (productId < 1 || quantity < 1 || lines.some((line) => line.productId === productId)) continue;
    lines.push({ productId, quantity });
    if (lines.length === MAX_LINES) break;
  }
  return lines;
}

export function serializeBasket(basket: Basket): string {
  return basket.map((line) => `${line.productId}:${line.quantity}`).join('|');
}

/** The Set-Cookie value that stores the basket, or deletes the cookie when the basket is empty. */
export function basketCookie(basket: Basket): string {
  const value = serializeBasket(basket);
  const maxAge = value ? BASKET_MAX_AGE_SECONDS : 0;
  return `${BASKET_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`;
}

export function quantityOf(basket: Basket, productId: number): number {
  return basket.find((line) => line.productId === productId)?.quantity ?? 0;
}

/** Sets the quantity of one product. 0 takes it out. A new product goes at the end. */
function withQuantity(basket: Basket, productId: number, quantity: number): Basket {
  if (quantity <= 0) return basket.filter((line) => line.productId !== productId);
  if (quantityOf(basket, productId) === 0) return [...basket, { productId, quantity }];
  return basket.map((line) => (line.productId === productId ? { productId, quantity } : line));
}

/**
 * Puts `quantity` more of a product in the basket, but never more than the
 * stock. A product that is out of stock does not go in.
 */
export function addToBasket(basket: Basket, product: Product, quantity = 1): Basket {
  const current = quantityOf(basket, product.id);
  const wanted = Math.min(current + quantity, product.stock);
  if (wanted <= current) return basket;
  if (current === 0 && basket.length >= MAX_LINES) return basket;
  return withQuantity(basket, product.id, wanted);
}

/**
 * Changes the quantity of a product that is already in the basket, to at most
 * the stock. 0 takes it out.
 */
export function setQuantity(basket: Basket, product: Product, quantity: number): Basket {
  if (quantityOf(basket, product.id) === 0) return basket;
  return withQuantity(basket, product.id, Math.min(quantity, product.stock));
}

export function removeFromBasket(basket: Basket, productId: number): Basket {
  return withQuantity(basket, productId, 0);
}

/**
 * True when a line is out of stock now, or asks for more than we have. The
 * checkout does not take such a basket: the visitor fixes it first.
 */
export function isShortOfStock(basket: PricedBasket): boolean {
  return basket.lines.some((line) => line.available < line.quantity);
}

/** A basket that can go to the checkout: not empty, and nothing short of stock. */
export function canCheckOut(basket: PricedBasket): boolean {
  return basket.lines.length > 0 && !isShortOfStock(basket);
}

/**
 * Puts today's prices and stock on the basket. A product that is no longer in
 * the store drops out. A product that is out of stock stays, so the visitor
 * sees it, but the total does not count it.
 */
export function priceBasket(basket: Basket, products: readonly Product[]): PricedBasket {
  const byId = new Map(products.map((product) => [product.id, product]));
  const lines: PricedLine[] = [];
  for (const { productId, quantity } of basket) {
    const product = byId.get(productId);
    if (!product) continue;
    const available = Math.min(quantity, product.stock);
    lines.push({ product, quantity, available, lineTotal: product.priceCents * available });
  }
  return {
    lines,
    count: lines.reduce((sum, line) => sum + line.available, 0),
    total: lines.reduce((sum, line) => sum + line.lineTotal, 0),
  };
}
