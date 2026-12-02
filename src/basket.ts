import type { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";

export type BasketLine = {
  productId: number;
  slug: string;
  name: string;
  photo: string;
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

/** Add `quantity` of a product. The total in the basket never goes above the stock. */
export function addToBasket(db: DatabaseSync, session: string, productId: number, quantity: number): AddResult {
  const p = db.prepare("SELECT stock, hidden FROM products WHERE id = ?").get(productId) as
    | { stock: number; hidden: number }
    | undefined;
  if (!p || p.hidden === 1) return "not-found";
  if (p.stock <= 0) return "sold-out";
  const row = db
    .prepare("SELECT quantity FROM basket_items WHERE session = ? AND product_id = ?")
    .get(session, productId) as { quantity: number } | undefined;
  const total = Math.min((row?.quantity ?? 0) + Math.max(1, quantity), p.stock);
  setQuantity(db, session, productId, total);
  return "ok";
}

/** Set the quantity of a line, capped at the stock. 0 or less removes the line. */
export function updateQuantity(db: DatabaseSync, session: string, productId: number, quantity: number): void {
  if (quantity <= 0) return removeFromBasket(db, session, productId);
  const p = db.prepare("SELECT stock FROM products WHERE id = ?").get(productId) as { stock: number } | undefined;
  if (!p) return removeFromBasket(db, session, productId);
  const row = db
    .prepare("SELECT 1 AS x FROM basket_items WHERE session = ? AND product_id = ?")
    .get(session, productId);
  if (!row) return;
  if (p.stock <= 0) return removeFromBasket(db, session, productId);
  setQuantity(db, session, productId, Math.min(quantity, p.stock));
}

function setQuantity(db: DatabaseSync, session: string, productId: number, quantity: number): void {
  db.prepare(
    `INSERT INTO basket_items (session, product_id, quantity) VALUES (?, ?, ?)
     ON CONFLICT (session, product_id) DO UPDATE SET quantity = excluded.quantity`,
  ).run(session, productId, quantity);
}

export function removeFromBasket(db: DatabaseSync, session: string, productId: number): void {
  db.prepare("DELETE FROM basket_items WHERE session = ? AND product_id = ?").run(session, productId);
}

/** Lines of a basket. Quantities are cut to the current stock; hidden or sold-out products drop out. */
export function getBasket(db: DatabaseSync, session: string): { lines: BasketLine[]; totalHellers: number } {
  const rows = db
    .prepare(
      `SELECT p.id, p.slug, p.name, p.photo, p.price_hellers, p.stock, b.quantity
       FROM basket_items b JOIN products p ON p.id = b.product_id
       WHERE b.session = ? AND p.hidden = 0 AND p.stock > 0
       ORDER BY b.rowid`,
    )
    .all(session) as {
    id: number;
    slug: string;
    name: string;
    photo: string;
    price_hellers: number;
    stock: number;
    quantity: number;
  }[];
  const lines = rows.map((r) => ({
    productId: r.id,
    slug: r.slug,
    name: r.name,
    photo: r.photo,
    priceHellers: r.price_hellers,
    stock: r.stock,
    quantity: Math.min(r.quantity, r.stock),
  }));
  return { lines, totalHellers: lines.reduce((s, l) => s + l.priceHellers * l.quantity, 0) };
}
