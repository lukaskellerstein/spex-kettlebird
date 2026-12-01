import { getVariants, type VariantWithProduct } from '../catalog.ts';
import type { Db } from '../db.ts';

/**
 * The basket lives in a cookie: "variantId x quantity" pairs, for example
 * "12x2.15x1". The customer needs no account, and the server keeps no state
 * for people who only look. Every value is checked again at checkout.
 *
 * The basket stays until its order is paid. The checkout does not empty it:
 * it puts the token of the new order in a second cookie (ORDER_COOKIE). When
 * that order is paid, the next page empties the basket. When it is cancelled,
 * the basket stays for a new try.
 */
export type Basket = Map<number, number>;

export const BASKET_COOKIE = 'kb_basket';
export const ORDER_COOKIE = 'kb_order';
export const MAX_QUANTITY = 99;
const MAX_LINES = 50;

export function parseBasket(value: string | undefined): Basket {
  const basket: Basket = new Map();
  if (!value) return basket;
  for (const part of value.split('.')) {
    const m = /^(\d{1,9})x(\d{1,3})$/.exec(part);
    if (!m) continue;
    const quantity = Math.min(Number(m[2]), MAX_QUANTITY);
    if (quantity > 0 && basket.size < MAX_LINES) basket.set(Number(m[1]), quantity);
  }
  return basket;
}

export function serializeBasket(basket: Basket): string {
  return [...basket].map(([id, qty]) => `${id}x${qty}`).join('.');
}

export function basketCount(basket: Basket): number {
  let n = 0;
  for (const qty of basket.values()) n += qty;
  return n;
}

export type BasketLine = {
  variant: VariantWithProduct;
  quantity: number;
  lineTotal: number;
  /** Why this line cannot be ordered now, or null. */
  problem: string | null;
};

export type BasketView = {
  lines: BasketLine[];
  itemsTotal: number;
  hasProblems: boolean;
};

/**
 * Reads the basket against the database. Items that no longer exist drop out.
 * `held` is stock that this customer's own unpaid order holds (variantId →
 * quantity). A new checkout cancels that order first, so this stock is free for it.
 */
export function loadBasket(db: Db, basket: Basket, held: ReadonlyMap<number, number> = new Map()): BasketView {
  const variants = getVariants(db, [...basket.keys()]);
  const lines: BasketLine[] = [];
  let itemsTotal = 0;
  for (const [variantId, quantity] of basket) {
    const variant = variants.get(variantId);
    if (!variant) continue;
    const available = variant.stock + (held.get(variantId) ?? 0);
    let problem: string | null = null;
    if (!variant.active || !variant.product.visible) problem = 'Toto zboží už neprodáváme.';
    else if (available === 0) problem = 'Vyprodáno.';
    else if (available < quantity) problem = `Skladem je jen ${available} ks.`;
    const lineTotal = variant.price * quantity;
    itemsTotal += lineTotal;
    lines.push({ variant, quantity, lineTotal, problem });
  }
  return { lines, itemsTotal, hasProblems: lines.some((l) => l.problem !== null) };
}
