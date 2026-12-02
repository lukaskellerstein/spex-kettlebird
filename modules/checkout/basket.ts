import type { Db } from "@/modules/platform/db";
import { getShopVariants, type ShopVariant } from "@/modules/catalog/storefront";

/** The basket is a small cookie of [variantId, quantity]; prices always come from the database. */
export type BasketItem = { v: string; q: number };

export interface BasketLine extends ShopVariant {
  quantity: number;
  line_cents: number;
}

export interface PricedBasket {
  lines: BasketLine[];
  subtotal_cents: number;
}

export const BASKET_COOKIE = "kb_basket";
const MAX_LINES = 30;
const MAX_QTY = 99;

export class BasketError extends Error {}

export function parseBasket(raw: string | undefined): BasketItem[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .filter((i) => i && typeof i.v === "string" && Number.isInteger(i.q) && i.q > 0)
      .slice(0, MAX_LINES)
      .map((i) => ({ v: i.v, q: Math.min(i.q, MAX_QTY) }));
  } catch {
    return [];
  }
}

export function serializeBasket(items: BasketItem[]): string {
  return JSON.stringify(items);
}

/** Lines for products that are still visible; vanished or hidden products drop out silently. */
export async function priceBasket(db: Db, items: BasketItem[]): Promise<PricedBasket> {
  const found = new Map((await getShopVariants(db, items.map((i) => i.v))).map((p) => [p.variant_id, p]));
  const lines: BasketLine[] = [];
  for (const i of items) {
    const p = found.get(i.v);
    if (!p) continue;
    lines.push({ ...p, quantity: i.q, line_cents: p.price_cents * i.q });
  }
  return { lines, subtotal_cents: lines.reduce((s, l) => s + l.line_cents, 0) };
}

async function availableFor(db: Db, variantId: string): Promise<number> {
  const [p] = await getShopVariants(db, [variantId]);
  if (!p) throw new BasketError("That product is not available.");
  return p.available;
}

export async function addToBasket(db: Db, items: BasketItem[], variantId: string, qty = 1): Promise<BasketItem[]> {
  const have = items.find((i) => i.v === variantId)?.q ?? 0;
  return setQuantity(db, items, variantId, have + qty);
}

/** Quantity 0 removes the line; above available stock is refused with the available number. */
export async function setQuantity(db: Db, items: BasketItem[], variantId: string, qty: number): Promise<BasketItem[]> {
  if (!Number.isInteger(qty) || qty < 0) throw new BasketError("Quantity must be a whole number.");
  const rest = items.filter((i) => i.v !== variantId);
  if (qty === 0) return rest;
  const avail = await availableFor(db, variantId);
  if (avail === 0) throw new BasketError("Sorry, that is out of stock.");
  if (qty > avail) throw new BasketError(`Only ${avail} available.`);
  if (qty > MAX_QTY) throw new BasketError(`You can order up to ${MAX_QTY} of one item.`);
  if (!items.some((i) => i.v === variantId) && rest.length >= MAX_LINES) throw new BasketError("The basket is full.");
  return items.some((i) => i.v === variantId)
    ? items.map((i) => (i.v === variantId ? { v: i.v, q: qty } : i))
    : [...items, { v: variantId, q: qty }];
}
