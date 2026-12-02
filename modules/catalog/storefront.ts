import type { Db } from "@/modules/platform/db";

/** Public read functions: hidden products and hidden variants never leave this file (INV-1). */

/** A product as the shop lists it: lowest price over its visible sizes, stock summed over them. */
export interface ShopProduct {
  id: string;
  kind_id: string;
  name: string;
  description: string;
  photo_url: string | null;
  price_cents: number;
  available: number;
  /** More than one size to choose from. */
  sized: boolean;
}

/** One sellable size (or the single variant of a teapot or cup). */
export interface ShopVariant {
  id: string; // product id
  kind_id: string;
  name: string;
  description: string;
  photo_url: string | null;
  variant_id: string;
  label: string;
  price_cents: number;
  available: number;
}

const AVAILABLE = `GREATEST(v.stock - COALESCE((SELECT SUM(r.quantity) FROM reservation r
  WHERE r.variant_id = v.id AND r.status = 'held' AND r.expires_at > now()), 0), 0)::int`;

const PRODUCT_SELECT = `
  SELECT p.id, p.kind_id, p.name, p.description, p.photo_url,
         MIN(v.price_cents)::int AS price_cents, SUM(${AVAILABLE})::int AS available, (COUNT(*) > 1) AS sized
  FROM product p JOIN variant v ON v.product_id = p.id
  WHERE p.hidden = false AND v.hidden = false`;

const VARIANT_SELECT = `
  SELECT p.id, p.kind_id, p.name, p.description, p.photo_url,
         v.id AS variant_id, v.label, v.price_cents, ${AVAILABLE} AS available
  FROM product p JOIN variant v ON v.product_id = p.id
  WHERE p.hidden = false AND v.hidden = false`;

export async function listShopProducts(db: Db, kindId?: string): Promise<ShopProduct[]> {
  const rows = kindId
    ? await db.query<ShopProduct>(`${PRODUCT_SELECT} AND p.kind_id = $1 GROUP BY p.id ORDER BY p.name`, [kindId])
    : await db.query<ShopProduct>(`${PRODUCT_SELECT} GROUP BY p.id ORDER BY p.name`);
  return rows.rows;
}

export async function getShopProduct(db: Db, id: string): Promise<ShopProduct | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return (await db.query<ShopProduct>(`${PRODUCT_SELECT} AND p.id = $1 GROUP BY p.id`, [id])).rows[0] ?? null;
}

/** The visible sizes of a product, smallest first. */
export async function getShopVariantsOf(db: Db, productId: string): Promise<ShopVariant[]> {
  if (!/^[0-9a-f-]{36}$/.test(productId)) return [];
  return (await db.query<ShopVariant>(`${VARIANT_SELECT} AND p.id = $1 ORDER BY v.sort, v.label`, [productId])).rows;
}

export async function getShopVariants(db: Db, variantIds: string[]): Promise<ShopVariant[]> {
  const ids = variantIds.filter((v) => /^[0-9a-f-]{36}$/.test(v));
  if (!ids.length) return [];
  return (await db.query<ShopVariant>(`${VARIANT_SELECT} AND v.id = ANY($1::uuid[])`, [ids])).rows;
}
