// The basket: the products a visitor collects before an order. It lives only in
// the visitor's browser, in the cookie `basket`, and never in the data file.
// The cookie holds `<product id>:<amount>` lines, in the order they first went
// in, joined with dots: `12:2.7:1` is 2 of product 12, then 1 of product 7.
// It holds no price and no name; those come from the data file each time.

import type { DatabaseSync } from 'node:sqlite';
import { readSetting } from './catalog.ts';

export type BasketLine = { productId: number; amount: number };

export const BASKET_COOKIE = 'basket';
/** 2 hours after the last change. A short basket cookie needs no EU consent. */
export const BASKET_MAX_AGE_SECONDS = 2 * 60 * 60;
export const MAX_LINES = 50;
export const MAX_AMOUNT = 9999;

const LINE = /^(\d{1,15}):(\d{1,4})$/;

/**
 * Reads the cookie value. Anything that breaks the rules gives an empty basket:
 * a visitor never writes this value by hand. A second line for the same
 * product is dropped.
 */
export function parseBasket(value: string | undefined | null): BasketLine[] {
  if (!value) return [];
  const parts = value.split('.');
  if (parts.length > MAX_LINES) return [];
  const lines: BasketLine[] = [];
  const seen = new Set<number>();
  for (const part of parts) {
    const match = LINE.exec(part);
    if (!match) return [];
    const productId = Number(match[1]);
    const amount = Number(match[2]);
    if (productId < 1 || amount < 1) return [];
    if (seen.has(productId)) continue;
    seen.add(productId);
    lines.push({ productId, amount });
  }
  return lines;
}

export function formatBasket(lines: readonly BasketLine[]): string {
  return lines.map((line) => `${line.productId}:${line.amount}`).join('.');
}

/** The `Set-Cookie` value for a basket. An empty basket deletes the cookie. */
export function basketCookie(lines: readonly BasketLine[]): string {
  const value = formatBasket(lines);
  const maxAge = lines.length === 0 ? 0 : BASKET_MAX_AGE_SECONDS;
  return `${BASKET_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`;
}

/** One more of a product, but never more than its stock. A stock of 0 changes nothing. */
export function addOne(lines: readonly BasketLine[], productId: number, stock: number): BasketLine[] {
  if (stock < 1) return [...lines];
  const index = lines.findIndex((line) => line.productId === productId);
  if (index === -1) {
    if (lines.length >= MAX_LINES) return [...lines];
    return [...lines, { productId, amount: 1 }];
  }
  const amount = Math.min(lines[index]!.amount + 1, stock, MAX_AMOUNT);
  return lines.map((line, i) => (i === index ? { productId, amount } : line));
}

/**
 * Sets the amount of a product that is in the basket. 0 takes it out. An
 * amount above the stock stays as asked (up to MAX_AMOUNT): readBasket lowers
 * it and tells the visitor why.
 */
export function setAmount(lines: readonly BasketLine[], productId: number, amount: number): BasketLine[] {
  if (!lines.some((line) => line.productId === productId)) return [...lines];
  if (amount <= 0) return removeLine(lines, productId);
  const capped = Math.min(amount, MAX_AMOUNT);
  return lines.map((line) => (line.productId === productId ? { productId, amount: capped } : line));
}

export function removeLine(lines: readonly BasketLine[], productId: number): BasketLine[] {
  return lines.filter((line) => line.productId !== productId);
}

// --- The check against the store data ---

export type BasketItem = {
  productId: number;
  name: string;
  /** The current price for one, in haléře. */
  priceMinor: number;
  amount: number;
  linePriceMinor: number;
  /** True when the basket holds all the stock. The pages never get the stock count itself. */
  allOfStock: boolean;
};

export type BasketView = {
  currency: string;
  locale: string;
  items: BasketItem[];
  /** The checked lines: what the cookie must hold now. */
  lines: BasketLine[];
  totalMinor: number;
  /** The sum of the amounts. */
  itemCount: number;
  /** What the check changed, and why, in line order. */
  messages: string[];
  changed: boolean;
};

type ProductRow = { id: number; name: string; price_minor: number; stock: number };

export const NO_LONGER_FOR_SALE = 'A product in your basket is no longer for sale. We took it out.';

/**
 * Checks the lines against the current store data: a product that no longer
 * exists or has no stock goes out, an amount above the stock goes down to the
 * stock, and every line gets the current price. The basket page, the catalog
 * and the checkout all read the basket through this one check.
 */
export function readBasket(db: DatabaseSync, lines: readonly BasketLine[]): BasketView {
  const currency = readSetting(db, 'currency');
  const locale = readSetting(db, 'locale');
  const products = new Map<number, ProductRow>();
  if (lines.length > 0) {
    const marks = lines.map(() => '?').join(', ');
    const rows = db
      .prepare(`SELECT id, name, price_minor, stock FROM products WHERE id IN (${marks})`)
      .all(...lines.map((line) => line.productId)) as ProductRow[];
    for (const row of rows) products.set(row.id, row);
  }

  const items: BasketItem[] = [];
  const messages: string[] = [];
  let changed = false;
  for (const line of lines) {
    const product = products.get(line.productId);
    if (!product) {
      changed = true;
      if (!messages.includes(NO_LONGER_FOR_SALE)) messages.push(NO_LONGER_FOR_SALE);
      continue;
    }
    if (product.stock < 1) {
      changed = true;
      messages.push(`${product.name} is out of stock now. We took it out of your basket.`);
      continue;
    }
    let amount = line.amount;
    if (amount > product.stock) {
      changed = true;
      amount = product.stock;
      messages.push(`We have only ${product.stock} of ${product.name}.`);
    }
    items.push({
      productId: product.id,
      name: product.name,
      priceMinor: product.price_minor,
      amount,
      linePriceMinor: product.price_minor * amount,
      allOfStock: amount === product.stock,
    });
  }

  return {
    currency,
    locale,
    items,
    lines: items.map((item) => ({ productId: item.productId, amount: item.amount })),
    totalMinor: items.reduce((sum, item) => sum + item.linePriceMinor, 0),
    itemCount: items.reduce((sum, item) => sum + item.amount, 0),
    messages,
    changed,
  };
}

/** What the catalog shows of the basket: the header count, and the amount on each card. */
export type BasketSummary = {
  itemCount: number;
  products: ReadonlyMap<number, { amount: number; allOfStock: boolean }>;
};

export const EMPTY_BASKET: BasketSummary = { itemCount: 0, products: new Map() };

export function summarize(view: BasketView): BasketSummary {
  return {
    itemCount: view.itemCount,
    products: new Map(view.items.map((item) => [item.productId, { amount: item.amount, allOfStock: item.allOfStock }])),
  };
}
