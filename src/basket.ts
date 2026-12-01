// The basket lives in a cookie: "variantId:quantity,variantId:quantity".
// No account and no database row is needed. Prices and stock always come
// from the database, so a changed cookie cannot change a price.
//
// The basket stays until its order is paid. At checkout, a second cookie
// remembers the token of that order. Only when that order is paid is the
// basket emptied (see routes/store.ts).

import type { Db } from './db.ts';

export const BASKET_COOKIE = 'kb_basket';
export const CHECKOUT_COOKIE = 'kb_checkout';
/** Both cookies live this long, in seconds. */
export const BASKET_MAX_AGE = 30 * 24 * 3600;
export const MAX_QTY = 99;
const MAX_LINES = 50;

export type Basket = Map<number, number>;

export function parseBasket(value: string | undefined): Basket {
  const basket: Basket = new Map();
  if (!value) return basket;
  for (const part of value.split(',').slice(0, MAX_LINES)) {
    const m = /^(\d{1,9}):(\d{1,3})$/.exec(part);
    if (!m) continue;
    const qty = Math.min(Number(m[2]), MAX_QTY);
    if (qty > 0) basket.set(Number(m[1]), qty);
  }
  return basket;
}

export function serializeBasket(basket: Basket): string {
  return [...basket].map(([id, qty]) => `${id}:${qty}`).join(',');
}

export function basketCount(basket: Basket): number {
  let n = 0;
  for (const qty of basket.values()) n += qty;
  return n;
}

export interface BasketLine {
  variantId: number;
  productName: string;
  productSlug: string;
  photoId: number | null;
  sizeGrams: number;
  unitPrice: number;
  quantity: number;
  stock: number;
  lineTotal: number;
}

export interface PricedBasket {
  lines: BasketLine[];
  subtotal: number;
  shipping: number;
  total: number;
  /** Messages about lines we removed or cut because of stock. */
  changes: string[];
  /** The basket after those changes. */
  cleaned: Basket;
  /** True if cleaned differs from the input. Then write it back to the cookie. */
  dirty: boolean;
}

interface VariantRow {
  id: number;
  size_grams: number;
  price: number;
  stock: number;
  active: number;
  name: string;
  slug: string;
  photo_id: number | null;
  hidden: number;
}

export function shippingFor(db: Db, subtotal: number): number {
  if (subtotal <= 0) return 0;
  const fee = Number(db.setting('shipping_fee')) || 0;
  const freeFrom = Number(db.setting('free_shipping_from')) || 0;
  return freeFrom > 0 && subtotal >= freeFrom ? 0 : fee;
}

/** Looks up prices and stock. Drops what is no longer for sale; cuts quantities to the stock. */
export function priceBasket(db: Db, basket: Basket): PricedBasket {
  const lines: BasketLine[] = [];
  const changes: string[] = [];
  const cleaned: Basket = new Map();
  for (const [variantId, wanted] of basket) {
    const v = db.get<VariantRow>(
      `SELECT v.id, v.size_grams, v.price, v.stock, v.active, p.name, p.slug, p.photo_id, p.hidden
       FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`,
      variantId,
    );
    if (!v) continue;
    const label = v.size_grams ? `${v.name}, ${v.size_grams} g` : v.name;
    if (!v.active || v.hidden) {
      changes.push(`${label} is no longer for sale. We took it out of your basket.`);
      continue;
    }
    if (v.stock <= 0) {
      changes.push(`${label} is sold out. We took it out of your basket.`);
      continue;
    }
    let quantity = wanted;
    if (quantity > v.stock) {
      quantity = v.stock;
      changes.push(`We have only ${v.stock} of ${label}. We changed your basket to ${v.stock}.`);
    }
    cleaned.set(variantId, quantity);
    lines.push({
      variantId,
      productName: v.name,
      productSlug: v.slug,
      photoId: v.photo_id,
      sizeGrams: v.size_grams,
      unitPrice: v.price,
      quantity,
      stock: v.stock,
      lineTotal: v.price * quantity,
    });
  }
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const shipping = shippingFor(db, subtotal);
  const dirty = cleaned.size !== basket.size || [...cleaned].some(([id, qty]) => basket.get(id) !== qty);
  return { lines, subtotal, shipping, total: subtotal + shipping, changes, cleaned, dirty };
}
