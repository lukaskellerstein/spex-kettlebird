// The basket lives in a cookie: "12:1,15:3" means variant 12 once, variant 15 three times.
// The cookie holds only ids and counts. Names, prices and stock always come from the database.

import type { Ctx } from "../context.ts";
import type { Db } from "../db.ts";
import { getVariants, itemName, type KindId } from "../catalog.ts";
import { serializeCookie } from "../lib/http.ts";
import { getShipping, shippingFor, type ShippingSettings } from "../settings.ts";

export const BASKET_COOKIE = "kb_basket";
export const MAX_LINES = 30;
export const MAX_QUANTITY = 99;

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
    ctx.setCookies.push(serializeCookie(BASKET_COOKIE, serializeBasket(items), { maxAgeSeconds: 60 * 60 * 24 * 30, secure }));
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
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
  stock: number;
};

export type Quote = {
  lines: BasketLine[];
  /** Things we changed in the basket, to tell the customer. */
  changes: string[];
  /** The basket after the changes. Write it back to the cookie. */
  items: BasketItem[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  /** How much more to spend for free shipping. null if it does not apply. */
  freeShippingRemainingCents: number | null;
};

/** Check the basket against the database: prices, stock, hidden products. */
export function quoteBasket(db: Db, items: BasketItem[], shipping: ShippingSettings = getShipping(db)): Quote {
  const variants = getVariants(
    db,
    items.map((i) => i.variantId),
  );
  const lines: BasketLine[] = [];
  const changes: string[] = [];
  for (const item of items) {
    const v = variants.get(item.variantId);
    if (!v || v.hidden) {
      changes.push(v ? `${itemName(v.productName, v.sizeGrams)} is no longer sold, so we took it out.` : "An item is no longer sold, so we took it out.");
      continue;
    }
    const name = itemName(v.productName, v.sizeGrams);
    if (v.stock <= 0) {
      changes.push(`${name} is out of stock, so we took it out.`);
      continue;
    }
    let quantity = item.quantity;
    if (quantity > v.stock) {
      quantity = v.stock;
      changes.push(`We have only ${v.stock} of ${name}, so we changed the quantity.`);
    }
    lines.push({
      variantId: v.id,
      productName: v.productName,
      name,
      slug: v.slug,
      kind: v.kind,
      sizeGrams: v.sizeGrams,
      imageId: v.imageId,
      unitPriceCents: v.priceCents,
      quantity,
      lineTotalCents: v.priceCents * quantity,
      stock: v.stock,
    });
  }
  const subtotalCents = lines.reduce((s, l) => s + l.lineTotalCents, 0);
  const shippingCents = shippingFor(subtotalCents, shipping);
  const freeShippingRemainingCents =
    shipping.freeFromCents !== null && shippingCents > 0 ? shipping.freeFromCents - subtotalCents : null;
  return {
    lines,
    changes,
    items: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
    freeShippingRemainingCents,
  };
}
