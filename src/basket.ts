// The basket: which items a visitor picked, and how many of each.
//
// The basket lives in the visitor's cookie as slugs and amounts only. Every
// name, price and stock comes from the database, so an edited cookie can
// change only the visitor's own basket, and never a price.
//
// These functions know nothing about Hono or SQLite. The routes, the views
// and later the checkout (003) all use them.

import type { Product } from './catalog.ts';

export interface BasketEntry {
  slug: string;
  amount: number;
}

export interface BasketLine {
  product: Product;
  amount: number;
  inStock: boolean;
  atLimit: boolean;
  lineTotalHalere: number;
}

export interface PricedBasket {
  lines: BasketLine[];
  pieces: number;
  totalHalere: number;
}

export type ProductsBySlug = ReadonlyMap<string, Product>;

// No line holds more pieces than this, also when the stock is higher.
export const MAX_AMOUNT = 999;

const LINE = /^([a-z0-9-]+):([1-9][0-9]{0,2})$/;

// Cookie text "sencha-kagoshima:2,earl-grey:3" to a list. A line that does
// not match is dropped. The same slug twice merges into the first place.
export function parseBasket(value: string | undefined): BasketEntry[] {
  const entries: BasketEntry[] = [];
  for (const part of (value ?? '').split(',')) {
    const match = LINE.exec(part);
    if (!match) continue;
    const slug = match[1]!;
    const amount = Number(match[2]);
    const same = entries.find((entry) => entry.slug === slug);
    if (same) same.amount = Math.min(same.amount + amount, MAX_AMOUNT);
    else entries.push({ slug, amount });
  }
  return entries;
}

export function serializeBasket(entries: readonly BasketEntry[]): string {
  return entries.map((entry) => `${entry.slug}:${entry.amount}`).join(',');
}

export function lineLimit(product: Product): number {
  return Math.min(product.stock, MAX_AMOUNT);
}

// Drops items that the store no longer has, and lowers amounts above the
// limit. A sold-out line stays as it is, so it comes back on a restock.
export function cleanBasket(entries: readonly BasketEntry[], products: ProductsBySlug): BasketEntry[] {
  const cleaned: BasketEntry[] = [];
  for (const entry of entries) {
    const product = products.get(entry.slug);
    if (!product) continue;
    const amount = product.stock > 0 ? Math.min(entry.amount, lineLimit(product)) : entry.amount;
    cleaned.push({ slug: entry.slug, amount });
  }
  return cleaned;
}

// Every piece in the basket, also pieces of an item that sold out.
export function countPieces(entries: readonly BasketEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.amount, 0);
}

export function priceBasket(entries: readonly BasketEntry[], products: ProductsBySlug): PricedBasket {
  const lines: BasketLine[] = [];
  for (const entry of entries) {
    const product = products.get(entry.slug);
    if (!product) continue;
    const inStock = product.stock > 0;
    lines.push({
      product,
      amount: entry.amount,
      inStock,
      atLimit: inStock && entry.amount >= lineLimit(product),
      lineTotalHalere: inStock ? product.priceHalere * entry.amount : 0,
    });
  }
  return {
    lines,
    pieces: countPieces(entries),
    totalHalere: lines.reduce((sum, line) => sum + line.lineTotalHalere, 0),
  };
}

export function addOne(entries: readonly BasketEntry[], product: Product): BasketEntry[] {
  const limit = lineLimit(product);
  const current = entries.find((entry) => entry.slug === product.slug);
  if (product.stock <= 0 || (current && current.amount >= limit)) return copy(entries);
  if (!current) return [...copy(entries), { slug: product.slug, amount: 1 }];
  return entries.map((entry) => (entry.slug === product.slug ? { slug: entry.slug, amount: entry.amount + 1 } : { ...entry }));
}

// Amount 0 removes the line. A sold-out line changes only by removal.
export function setAmount(entries: readonly BasketEntry[], product: Product, amount: number): BasketEntry[] {
  if (amount === 0) return removeLine(entries, product.slug);
  if (product.stock <= 0) return copy(entries);
  const amountNow = Math.min(amount, lineLimit(product));
  return entries.map((entry) => (entry.slug === product.slug ? { slug: entry.slug, amount: amountNow } : { ...entry }));
}

export function removeLine(entries: readonly BasketEntry[], slug: string): BasketEntry[] {
  return entries.filter((entry) => entry.slug !== slug).map((entry) => ({ ...entry }));
}

function copy(entries: readonly BasketEntry[]): BasketEntry[] {
  return entries.map((entry) => ({ ...entry }));
}
