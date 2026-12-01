// The basket lives in a cookie: "12:1,15:3" means variant 12 once, variant 15 three times.
// The cookie holds only ids and counts. Names, prices and stock always come from the database.
//
// The basket stays as the customer made it until they place the order. Only the customer
// changes it, with one exception: an item we deleted for good is taken out.

import type { Ctx } from "../context.ts";
import type { Db } from "../db.ts";
import { getVariants, itemName, type KindId } from "../catalog.ts";
import { serializeCookie } from "../lib/http.ts";
import { getShipping, shippingFor } from "../settings.ts";

export const BASKET_COOKIE = "kb_basket";
export const MAX_LINES = 30;
export const MAX_QUANTITY = 99;
/** The basket cookie lasts 30 days after the last change. */
export const BASKET_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type BasketItem = { variantId: number; quantity: number };

export function parseBasket(value: string | undefined): BasketItem[] {
  if (!value) return [];
  const items: BasketItem[] = [];
  const seen = new Set<number>();
  for (const part of value.split(",")) {
    const m = /^(\d{1,9}):(\d{1,3})$/.exec(part);
    if (!m) continue;
    const variantId = Number(m[1]);
    const quantity = Math.min(Number(m[2]), MAX_QUANTITY);
    if (quantity < 1 || seen.has(variantId)) continue;
    seen.add(variantId);
    items.push({ variantId, quantity });
    if (items.length >= MAX_LINES) break;
  }
  return items;
}

export function serializeBasket(items: BasketItem[]): string {
  return items.map((i) => `${i.variantId}:${i.quantity}`).join(",");
}

export function readBasket(ctx: Ctx): BasketItem[] {
  return parseBasket(ctx.cookies.get(BASKET_COOKIE));
}

export function writeBasket(ctx: Ctx, items: BasketItem[]): void {
  const secure = ctx.deps.config.production;
  if (items.length === 0) {
    ctx.setCookies.push(serializeCookie(BASKET_COOKIE, "", { maxAgeSeconds: 0, secure }));
  } else {
    ctx.setCookies.push(serializeCookie(BASKET_COOKIE, serializeBasket(items), { maxAgeSeconds: BASKET_MAX_AGE_SECONDS, secure }));
  }
  // Later reads in the same request see the new basket.
  ctx.cookies.set(BASKET_COOKIE, serializeBasket(items));
}

export function basketItemCount(ctx: Ctx): number {
  return readBasket(ctx).reduce((sum, i) => sum + i.quantity, 0);
}

export function addToBasket(items: BasketItem[], variantId: number, quantity: number): BasketItem[] {
  const existing = items.find((i) => i.variantId === variantId);
  if (existing) {
    return items.map((i) =>
      i.variantId === variantId ? { variantId, quantity: Math.min(i.quantity + quantity, MAX_QUANTITY) } : i,
    );
  }
  if (items.length >= MAX_LINES) return items;
  return [...items, { variantId, quantity: Math.min(quantity, MAX_QUANTITY) }];
}

export function setQuantity(items: BasketItem[], variantId: number, quantity: number): BasketItem[] {
  if (quantity <= 0) return items.filter((i) => i.variantId !== variantId);
  return items.map((i) => (i.variantId === variantId ? { variantId, quantity: Math.min(quantity, MAX_QUANTITY) } : i));
}

export type BasketLine = {
  variantId: number;
  productName: string;
  name: string;
  slug: string;
  kind: KindId;
  sizeGrams: number | null;
  imageId: number | null;
  /** The product is hidden: we do not sell it now. */
  hidden: boolean;
  unitPriceCents: number;
  /** What the customer asked for. We never lower it on our own. */
  quantity: number;
  lineTotalCents: number;
  /** How many the customer can order now: the stock, plus what their own unpaid order holds. */
  available: number;
  /** Why the customer cannot order this line now, or null. The line stays in the basket, but not in the total. */
  problem: string | null;
};

export type Quote = {
  /** Every item in the basket, in basket order, also the ones the customer cannot order now. */
  lines: BasketLine[];
  /** True if the basket has items and every line can be ordered as it is. Checkout needs this. */
  canOrder: boolean;
  /** Items that are gone for good, which we took out. Tell the customer. */
  changes: string[];
  /** The basket without the items that are gone for good. Write it back to the cookie. */
  items: BasketItem[];
  /** Only the lines without a problem count in the totals. */
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  /** How much more to spend for free shipping. null if it does not apply. */
  freeShippingRemainingCents: number | null;
};

/**
 * Check the basket against the database: prices, stock, hidden products.
 *
 * Stock can be short for a while: an unpaid order holds it, or we restock tomorrow.
 * So a short or hidden item stays in the basket with a problem, and does not count
 * in the totals. The customer decides what to do with it.
 *
 * held: stock that the customer's own unpaid order holds (variant id -> quantity).
 * That stock is theirs, so it counts as available to them.
 */
export function quoteBasket(db: Db, items: BasketItem[], held: ReadonlyMap<number, number> = new Map()): Quote {
  const shipping = getShipping(db);
  const variants = getVariants(
    db,
    items.map((i) => i.variantId),
  );
  const lines: BasketLine[] = [];
  const changes: string[] = [];
  for (const item of items) {
    const v = variants.get(item.variantId);
    if (!v) {
      // We deleted this size or product. It cannot come back, and a new item can get its id later.
      changes.push("An item is no longer sold, so we took it out.");
      continue;
    }
    const available = v.stock + (held.get(v.id) ?? 0);
    let problem: string | null = null;
    if (v.hidden) problem = "We do not sell this right now.";
    else if (available <= 0) problem = "Out of stock right now.";
    else if (item.quantity > available) problem = `We have only ${available} right now. Lower the quantity to order it.`;
    lines.push({
      variantId: v.id,
      productName: v.productName,
      name: itemName(v.productName, v.sizeGrams),
      slug: v.slug,
      kind: v.kind,
      sizeGrams: v.sizeGrams,
      imageId: v.imageId,
      hidden: v.hidden,
      unitPriceCents: v.priceCents,
      quantity: item.quantity,
      lineTotalCents: v.priceCents * item.quantity,
      available,
      problem,
    });
  }
  const orderable = lines.filter((l) => l.problem === null);
  const subtotalCents = orderable.reduce((s, l) => s + l.lineTotalCents, 0);
  const shippingCents = shippingFor(subtotalCents, shipping);
  const freeShippingRemainingCents =
    shipping.freeFromCents !== null && shippingCents > 0 ? shipping.freeFromCents - subtotalCents : null;
  return {
    lines,
    canOrder: lines.length > 0 && orderable.length === lines.length,
    changes,
    items: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
    freeShippingRemainingCents,
  };
}

/** The problems in a quote, as sentences. */
export function quoteProblems(q: Quote): string[] {
  return [
    ...q.changes,
    ...q.lines.filter((l) => l.problem !== null).map((l) => `${l.name}: ${l.problem}`),
    ...(q.lines.length === 0 ? ["Your basket is empty."] : []),
  ];
}
