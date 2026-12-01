// The basket: the basket cookie read and written, the add, set and remove changes held
// to the stock, and the lines, total and piece count against the products of now.

import type { Product } from "./catalog.ts";

export interface BasketEntry {
  id: number;
  amount: number;
}

export interface BasketLine {
  product: Product;
  amount: number;
  sumCzk: number;
  stockNote: string;
}

const COOKIE_NAME = "basket";
const VALUE_FORM = /^[0-9]+:[0-9]+(\.[0-9]+:[0-9]+)*$/;

// The basket of a Cookie header (E2). A value it cannot read, and no cookie, is [].
export function readBasket(cookieHeader: string | undefined): BasketEntry[] {
  if (cookieHeader === undefined) return [];
  let value: string | undefined;
  for (const pair of cookieHeader.split(";")) {
    const trimmed = pair.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq).trim() === COOKIE_NAME) {
      value = trimmed.slice(eq + 1).trim();
      break;
    }
  }
  if (value === undefined || !VALUE_FORM.test(value)) return [];
  const entries: BasketEntry[] = [];
  const seen = new Set<number>();
  for (const part of value.split(".")) {
    const [idText, amountText] = part.split(":");
    const id = Number(idText);
    const amount = Number(amountText);
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(amount) || amount < 1) return [];
    if (seen.has(id)) return [];
    seen.add(id);
    entries.push({ id, amount });
  }
  return entries;
}

// The Set-Cookie line of a basket (D12).
export function basketSetCookie(entries: readonly BasketEntry[]): string {
  if (entries.length === 0) return `${COOKIE_NAME}=; Max-Age=0; Path=/`;
  const value = entries.map((e) => `${e.id}:${e.amount}`).join(".");
  return `${COOKIE_NAME}=${value}; Max-Age=7200; Path=/; HttpOnly; SameSite=Lax`;
}

// The entries whose id is a product, in order.
export function knownEntries(entries: readonly BasketEntry[], products: readonly Product[]): BasketEntry[] {
  const ids = new Set(products.map((p) => p.id));
  return entries.filter((e) => ids.has(e.id)).map((e) => ({ ...e }));
}

// Add 1 piece, never above the stock; a stock of 0 leaves the basket as it was (D13).
export function addPiece(entries: readonly BasketEntry[], product: Product): BasketEntry[] {
  const copy = entries.map((e) => ({ ...e }));
  if (product.stock < 1) return copy;
  const line = copy.find((e) => e.id === product.id);
  if (line === undefined) {
    copy.push({ id: product.id, amount: 1 });
  } else {
    line.amount = Math.min(line.amount + 1, product.stock);
  }
  return copy;
}

// Set the amount, held to the stock; 0 takes the line out (D13).
export function setAmount(entries: readonly BasketEntry[], product: Product, amount: number): BasketEntry[] {
  const held = Math.min(amount, product.stock);
  if (held < 1) return removeLine(entries, product.id);
  const copy = entries.map((e) => ({ ...e }));
  const line = copy.find((e) => e.id === product.id);
  if (line === undefined) {
    copy.push({ id: product.id, amount: held });
  } else {
    line.amount = held;
  }
  return copy;
}

// Take the line out, or change nothing (D13).
export function removeLine(entries: readonly BasketEntry[], id: number): BasketEntry[] {
  return entries.filter((e) => e.id !== id).map((e) => ({ ...e }));
}

// The lines of the basket against the products of now (E3), in cookie order.
export function basketLines(entries: readonly BasketEntry[], products: readonly Product[]): BasketLine[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines: BasketLine[] = [];
  for (const entry of entries) {
    const product = byId.get(entry.id);
    if (product === undefined) continue;
    const amount = Math.max(0, Math.min(entry.amount, product.stock));
    let stockNote = "";
    if (product.stock < 1) stockNote = "Out of stock";
    else if (amount === product.stock) stockNote = `Only ${product.stock} in stock`;
    lines.push({ product, amount, sumCzk: product.priceCzk * amount, stockNote });
  }
  return lines;
}

export function basketTotal(lines: readonly BasketLine[]): number {
  return lines.reduce((sum, line) => sum + line.sumCzk, 0);
}

export function basketPieces(lines: readonly BasketLine[]): number {
  return lines.reduce((sum, line) => sum + line.amount, 0);
}
