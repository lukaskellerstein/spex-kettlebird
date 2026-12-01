import type { DatabaseSync } from 'node:sqlite';
import { getProductsByIds, isInStock, type Product } from './catalog.ts';

/**
 * The basket: product id -> amount, in the order the products were first added.
 * It lives in the visitor's browser as a cookie and holds only ids and amounts,
 * never names or prices.
 */
export type Basket = Map<number, number>;

export const BASKET_COOKIE = 'basket';
/** 400 days, the longest Chrome keeps a cookie. */
export const BASKET_MAX_AGE = 400 * 24 * 60 * 60;
export const MAX_LINES = 50;

const PART = /^(\d{1,9}):(\d{1,9})$/;

/** Reads `id:qty.id:qty` into a basket. Bad, zero, duplicate, or surplus parts are dropped. */
export function parseBasket(value: string | undefined | null): Basket {
  const basket: Basket = new Map();
  if (!value) return basket;
  for (const part of value.split('.')) {
    if (basket.size >= MAX_LINES) break;
    const match = PART.exec(part);
    if (!match) continue;
    const id = Number(match[1]);
    const qty = Number(match[2]);
    if (id < 1 || qty < 1 || basket.has(id)) continue;
    basket.set(id, qty);
  }
  return basket;
}

/** Writes a basket as `id:qty.id:qty` (only digits, `:` and `.`, so no encoding is needed). */
export function serializeBasket(basket: Basket): string {
  return [...basket].map(([id, qty]) => `${id}:${qty}`).join('.');
}

/** Finds the `basket` cookie value in a `Cookie` request header. */
export function readBasketCookie(header: string | undefined): string | undefined {
  if (!header) return undefined;
  for (const pair of header.split(';')) {
    const eq = pair.indexOf('=');
    if (eq < 0) continue;
    if (pair.slice(0, eq).trim() === BASKET_COOKIE) return pair.slice(eq + 1).trim();
  }
  return undefined;
}

/** The `Set-Cookie` value that stores the basket, or clears it when it is empty. */
export function basketSetCookie(basket: Basket): string {
  const attrs = 'Path=/; HttpOnly; SameSite=Lax';
  return basket.size === 0
    ? `${BASKET_COOKIE}=; Max-Age=0; ${attrs}`
    : `${BASKET_COOKIE}=${serializeBasket(basket)}; Max-Age=${BASKET_MAX_AGE}; ${attrs}`;
}

/** Puts one more of the product in the basket, never above its stock. Unknown or sold-out products change nothing. */
export function addItem(basket: Basket, product: Pick<Product, 'id' | 'stock'> | undefined): Basket {
  if (!product || !isInStock(product)) return basket;
  const current = basket.get(product.id) ?? 0;
  if (current >= product.stock) return basket;
  if (current === 0 && basket.size >= MAX_LINES) return basket;
  const next = new Map(basket);
  next.set(product.id, current + 1);
  return next;
}

/**
 * Sets the amount of a product: 0 takes it out, more than the stock becomes the stock.
 * An unknown product is dropped; a sold-out product keeps its line (it can only be removed).
 */
export function setQuantity(
  basket: Basket,
  id: number,
  product: Pick<Product, 'id' | 'stock'> | undefined,
  quantity: number,
): Basket {
  if (!Number.isInteger(quantity) || quantity < 0) return basket;
  if (!product || quantity === 0) return removeItem(basket, id);
  if (!isInStock(product)) return basket;
  if (!basket.has(id) && basket.size >= MAX_LINES) return basket;
  const next = new Map(basket);
  next.set(id, Math.min(quantity, product.stock));
  return next;
}

/** Takes the product out of the basket. */
export function removeItem(basket: Basket, id: number): Basket {
  if (!basket.has(id)) return basket;
  const next = new Map(basket);
  next.delete(id);
  return next;
}

export interface BasketLine {
  product: Product;
  quantity: number;
  inStock: boolean;
  /** The amount equals the stock: "Add" changes nothing more. */
  atCap: boolean;
  /** Price × amount; 0 for a sold-out line, which is left out of the total. */
  lineTotalHalere: number;
}

export interface BasketView {
  lines: BasketLine[];
  totalHalere: number;
  /** The basket after dropping unknown products and capping amounts at the current stock. */
  cleaned: Basket;
}

/** Builds the basket lines from fresh product rows. */
export function basketLines(db: DatabaseSync, basket: Basket): BasketView {
  const products = getProductsByIds(db, [...basket.keys()]);
  const lines: BasketLine[] = [];
  const cleaned: Basket = new Map();
  for (const [id, stored] of basket) {
    const product = products.get(id);
    if (!product) continue;
    const inStock = isInStock(product);
    const quantity = inStock ? Math.min(stored, product.stock) : stored;
    cleaned.set(id, quantity);
    lines.push({
      product,
      quantity,
      inStock,
      atCap: inStock && quantity >= product.stock,
      lineTotalHalere: inStock ? product.priceHalere * quantity : 0,
    });
  }
  return { lines, totalHalere: basketTotal(lines), cleaned };
}

/** Sum of the in-stock lines. */
export function basketTotal(lines: BasketLine[]): number {
  return lines.reduce((sum, line) => sum + line.lineTotalHalere, 0);
}

/** How many items the basket holds (the sum of the amounts). */
export function itemCount(basket: Basket): number {
  let n = 0;
  for (const qty of basket.values()) n += qty;
  return n;
}
