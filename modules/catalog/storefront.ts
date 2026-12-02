import type { Db } from "@/modules/platform/db";

/** Public read functions: hidden products and hidden variants never leave this file (INV-1). */

export interface ShopProduct {
  id: string;
  kind_id: string;
  name: string;
  description: string;
  photo_url: string | null;
  variant_id: string;
  price_cents: number;
  available: number;
}

const AVAILABLE = `GREATEST(v.stock - COALESCE((SELECT SUM(r.quantity) FROM reservation r
  WHERE r.variant_id = v.id AND r.status = 'held' AND r.expires_at > now()), 0), 0)::int`;

const SELECT = `
  SELECT p.id, p.kind_id, p.name, p.description, p.photo_url,
         v.id AS variant_id, v.price_cents, ${AVAILABLE} AS available
  FROM product p JOIN variant v ON v.product_id = p.id
  WHERE p.hidden = false AND v.hidden = false`;

export async function listShopProducts(db: Db, kindId?: string): Promise<ShopProduct[]> {
  const rows = kindId
    ? await db.query<ShopProduct>(`${SELECT} AND p.kind_id = $1 ORDER BY p.name, v.sort`, [kindId])
    : await db.query<ShopProduct>(`${SELECT} ORDER BY p.name, v.sort`);
  return rows.rows;
}

export async function getShopProduct(db: Db, id: string): Promise<ShopProduct | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return (await db.query<ShopProduct>(`${SELECT} AND p.id = $1 ORDER BY v.sort LIMIT 1`, [id])).rows[0] ?? null;
}

export async function getShopVariants(db: Db, variantIds: string[]): Promise<ShopProduct[]> {
  const ids = variantIds.filter((v) => /^[0-9a-f-]{36}$/.test(v));
  if (!ids.length) return [];
  return (await db.query<ShopProduct>(`${SELECT} AND v.id = ANY($1::uuid[])`, [ids])).rows;
}
