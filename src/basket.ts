import type { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { hasSizes } from "./products.ts";
import type { Kind } from "./products.ts";

export type BasketLine = {
  productId: number;
  slug: string;
  name: string;
  photo: string;
  /** Size in grams for a tea; 0 for a teapot or cup. */
  grams: number;
  /** Unit price in hellers, VAT included. */
  priceHellers: number;
  quantity: number;
  stock: number;
};

export type AddResult = "ok" | "sold-out" | "not-found";

/** A new random session id for the basket cookie. */
export function newSessionId(): string {
  return randomBytes(24).toString("hex");
}

export function isSessionId(s: string | undefined): s is string {
  return !!s && /^[0-9a-f]{48}$/.test(s);
}

/** What a basket line can be bought as: a tea in one size (grams), or a teapot or cup (grams 0). */
type Offer = { grams: number; stock: number; hidden: boolean };

/** The product, or its size. A tea with no size given is sold in 100 g. Undefined when there is no such offer. */
function findOffer(db: DatabaseSync, productId: number, size: number | undefined): Offer | undefined {
  const p = db.prepare("SELECT kind, stock, hidden FROM products WHERE id = ?").get(productId) as
    | { kind: Kind; stock: number; hidden: number }
    | undefined;
  if (!p) return undefined;
  if (!hasSizes(p.kind)) {
    return size ? undefined : { grams: 0, stock: p.stock, hidden: p.hidden === 1 };
  }
  const grams = size ?? 100;
  const s = db
    .prepare("SELECT stock FROM product_sizes WHERE product_id = ? AND grams = ?")
    .get(productId, grams) as { stock: number } | undefined;
  return s && { grams, stock: s.stock, hidden: p.hidden === 1 };
}

/** Add `quantity` of a product in a size. The total in the basket never goes above the stock of that size. */
export function addToBasket(
  db: DatabaseSync,
  session: string,
  productId: number,
  quantity: number,
  size?: number,
): AddResult {
  const o = findOffer(db, productId, size);
  if (!o || o.hidden) return "not-found";
  if (o.stock <= 0) return "sold-out";
  const row = db
    .prepare("SELECT quantity FROM basket_items WHERE session = ? AND product_id = ? AND grams = ?")
    .get(session, productId, o.grams) as { quantity: number } | undefined;
  const total = Math.min((row?.quantity ?? 0) + Math.max(1, quantity), o.stock);
  setQuantity(db, session, productId, o.grams, total);
  return "ok";
}

/** Set the quantity of a line, capped at the stock. 0 or less removes the line. */
export function updateQuantity(
  db: DatabaseSync,
  session: string,
  productId: number,
  quantity: number,
  sizeGiven?: number,
): void {
  const size = lineGrams(db, productId, sizeGiven);
  if (quantity <= 0) return removeFromBasket(db, session, productId, size);
  const row = db
    .prepare("SELECT 1 AS x FROM basket_items WHERE session = ? AND product_id = ? AND grams = ?")
    .get(session, productId, size);
  if (!row) return;
  const o = findOffer(db, productId, size || undefined);
  if (!o || o.stock <= 0) return removeFromBasket(db, session, productId, size);
  setQuantity(db, session, productId, size, Math.min(quantity, o.stock));
}

function setQuantity(db: DatabaseSync, session: string, productId: number, grams: number, quantity: number): void {
  db.prepare(
    `INSERT INTO basket_items (session, product_id, grams, quantity) VALUES (?, ?, ?, ?)
     ON CONFLICT (session, product_id, grams) DO UPDATE SET quantity = excluded.quantity`,
  ).run(session, productId, grams, quantity);
}

/** The size of a basket line: the one given, else 100 g for a tea and 0 for a teapot or cup. */
function lineGrams(db: DatabaseSync, productId: number, size: number | undefined): number {
  if (size !== undefined) return size;
  const p = db.prepare("SELECT kind FROM products WHERE id = ?").get(productId) as { kind: Kind } | undefined;
  return p && hasSizes(p.kind) ? 100 : 0;
}

export function removeFromBasket(db: DatabaseSync, session: string, productId: number, sizeGiven?: number): void {
  const size = lineGrams(db, productId, sizeGiven);
  db.prepare("DELETE FROM basket_items WHERE session = ? AND product_id = ? AND grams = ?").run(
    session,
    productId,
    size,
  );
}

/** Lines of a basket. Quantities are cut to the current stock; hidden or sold-out lines drop out. */
export function getBasket(db: DatabaseSync, session: string): { lines: BasketLine[]; totalHellers: number } {
  const rows = db
    .prepare(
      `SELECT p.id, p.slug, p.name, p.photo, b.grams, b.quantity,
              COALESCE(s.price_hellers, p.price_hellers) AS price_hellers,
              COALESCE(s.stock, p.stock) AS stock
       FROM basket_items b
       JOIN products p ON p.id = b.product_id
       LEFT JOIN product_sizes s ON s.product_id = b.product_id AND s.grams = b.grams
       WHERE b.session = ? AND p.hidden = 0 AND COALESCE(s.stock, p.stock) > 0
         AND (b.grams = 0 OR s.grams IS NOT NULL)
       ORDER BY b.rowid`,
    )
    .all(session) as {
    id: number;
    slug: string;
    name: string;
    photo: string;
    grams: number;
    price_hellers: number;
    stock: number;
    quantity: number;
  }[];
  const lines = rows.map((r) => ({
    productId: r.id,
    slug: r.slug,
    name: r.name,
    photo: r.photo,
    grams: r.grams,
    priceHellers: r.price_hellers,
    stock: r.stock,
    quantity: Math.min(r.quantity, r.stock),
  }));
  return { lines, totalHellers: lines.reduce((s, l) => s + l.priceHellers * l.quantity, 0) };
}
