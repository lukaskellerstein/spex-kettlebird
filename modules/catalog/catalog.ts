import type { Db } from "@/modules/platform/db";
import { SIZES, UNSIZED_KIND, defaultLabel, isSize, sizeSort } from "./sizes";

export interface Kind {
  id: string;
  name: string;
}

export interface AdminProduct {
  id: string;
  kind_id: string;
  name: string;
  description: string;
  photo_url: string | null;
  hidden: boolean;
  /** The first variant: the only one for teapots and cups. */
  variant_id: string;
  /** Lowest price over all sizes, and total stock and holds. */
  price_cents: number;
  stock: number;
  held: number;
  sized: boolean;
}

export interface AdminVariant {
  id: string;
  label: string;
  price_cents: number;
  stock: number;
  hidden: boolean;
  held: number;
}

export interface ProductInput {
  kindId: string;
  name: string;
  description: string;
  priceCents: number;
  stock: number;
  photoUrl?: string | null;
}

export class CatalogError extends Error {}

export async function listKinds(db: Db): Promise<Kind[]> {
  return (await db.query<Kind>(`SELECT id, name FROM kind ORDER BY sort`)).rows;
}

const HELD = `COALESCE((SELECT SUM(r.quantity) FROM reservation r
  WHERE r.variant_id = v.id AND r.status = 'held' AND r.expires_at > now()), 0)`;

const ADMIN_SELECT = `
  SELECT p.id, p.kind_id, p.name, p.description, p.photo_url, p.hidden,
         (array_agg(v.id ORDER BY v.sort, v.label))[1] AS variant_id,
         MIN(v.price_cents)::int AS price_cents, SUM(v.stock)::int AS stock, SUM(${HELD})::int AS held,
         (p.kind_id <> '${UNSIZED_KIND}') AS sized
  FROM product p JOIN variant v ON v.product_id = p.id`;
const ADMIN_GROUP = `GROUP BY p.id`;

/** Back-office list. Owners only: callers must have passed requireOwner. */
export async function listAdminProducts(db: Db): Promise<AdminProduct[]> {
  return (await db.query<AdminProduct>(`${ADMIN_SELECT} ${ADMIN_GROUP} ORDER BY p.created_at, p.name`)).rows;
}

export async function getAdminProduct(db: Db, id: string): Promise<AdminProduct | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return (await db.query<AdminProduct>(`${ADMIN_SELECT} WHERE p.id = $1 ${ADMIN_GROUP}`, [id])).rows[0] ?? null;
}

export async function listVariants(db: Db, productId: string): Promise<AdminVariant[]> {
  return (
    await db.query<AdminVariant>(
      `SELECT v.id, v.label, v.price_cents, v.stock, v.hidden, ${HELD}::int AS held
       FROM variant v WHERE v.product_id = $1 ORDER BY v.sort, v.label`,
      [productId],
    )
  ).rows;
}

function validate(input: ProductInput): void {
  if (!input.name.trim()) throw new CatalogError("Name is required.");
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) throw new CatalogError("Price is not valid.");
  if (!Number.isInteger(input.stock) || input.stock < 0) throw new CatalogError("Stock cannot be negative.");
}

/** Every product gets one default variant that carries price and stock (AD-2). */
export async function createProduct(db: Db, input: ProductInput): Promise<string> {
  validate(input);
  return db.tx(async (t) => {
    const kind = await t.query(`SELECT 1 FROM kind WHERE id = $1`, [input.kindId]);
    if (!kind.rows.length) throw new CatalogError("Pick a kind.");
    const p = await t.query<{ id: string }>(
      `INSERT INTO product (kind_id, name, description, photo_url) VALUES ($1,$2,$3,$4) RETURNING id`,
      [input.kindId, input.name.trim(), input.description.trim(), input.photoUrl ?? null],
    );
    // Teas start with their 100 g size; teapots and cups with one unlabelled variant (AD-2).
    const label = defaultLabel(input.kindId);
    await t.query(`INSERT INTO variant (product_id, label, sort, price_cents, stock) VALUES ($1,$2,$3,$4,$5)`, [
      p.rows[0].id,
      label,
      label ? sizeSort("100 g") : 0,
      input.priceCents,
      input.stock,
    ]);
    return p.rows[0].id;
  });
}

/** Price is edited here only for unsized products; sized teas have a price per size (setVariantPrice). */
export async function updateProduct(
  db: Db,
  id: string,
  input: Omit<ProductInput, "stock" | "priceCents"> & { priceCents?: number },
): Promise<void> {
  validate({ ...input, priceCents: input.priceCents ?? 0, stock: 0 });
  await db.tx(async (t) => {
    const cur = (await t.query<{ kind_id: string }>(`SELECT kind_id FROM product WHERE id = $1`, [id])).rows[0];
    if (!cur) throw new CatalogError("Product not found.");
    if ((cur.kind_id === UNSIZED_KIND) !== (input.kindId === UNSIZED_KIND)) {
      throw new CatalogError("A tea cannot become a teapot or cup, or the other way round. Add a new product instead.");
    }
    await t.query(
      `UPDATE product SET kind_id=$2, name=$3, description=$4, photo_url=COALESCE($5, photo_url) WHERE id=$1`,
      [id, input.kindId, input.name.trim(), input.description.trim(), input.photoUrl ?? null],
    );
    if (input.priceCents !== undefined && input.kindId === UNSIZED_KIND) {
      await t.query(`UPDATE variant SET price_cents=$2 WHERE product_id=$1`, [id, input.priceCents]);
    }
  });
}

export async function setVariantPrice(db: Db, variantId: string, priceCents: number): Promise<void> {
  if (!Number.isInteger(priceCents) || priceCents < 0) throw new CatalogError("Price is not valid.");
  await db.query(`UPDATE variant SET price_cents=$2 WHERE id=$1`, [variantId, priceCents]);
}

/** A tea gets 50 g, 100 g or 250 g with its own price and stock; each size once. Teapots and cups get none. */
export async function addSize(db: Db, productId: string, size: string, priceCents: number, stock: number): Promise<void> {
  if (!isSize(size)) throw new CatalogError(`Sizes are ${SIZES.join(", ")}.`);
  if (!Number.isInteger(priceCents) || priceCents < 0) throw new CatalogError("Price is not valid.");
  if (!Number.isInteger(stock) || stock < 0) throw new CatalogError("Stock cannot be negative.");
  await db.tx(async (t) => {
    const p = (await t.query<{ kind_id: string }>(`SELECT kind_id FROM product WHERE id = $1`, [productId])).rows[0];
    if (!p) throw new CatalogError("Product not found.");
    if (p.kind_id === UNSIZED_KIND) throw new CatalogError("Teapots and cups have no sizes.");
    const dup = await t.query(`SELECT 1 FROM variant WHERE product_id = $1 AND label = $2`, [productId, size]);
    if (dup.rows.length) throw new CatalogError(`This tea already has a ${size} size.`);
    await t.query(`INSERT INTO variant (product_id, label, sort, price_cents, stock) VALUES ($1,$2,$3,$4,$5)`, [
      productId, size, sizeSort(size), priceCents, stock,
    ]);
  });
}

/** Hide or show one size; the other sizes are untouched. */
export async function setVariantHidden(db: Db, variantId: string, hidden: boolean): Promise<void> {
  await db.query(`UPDATE variant SET hidden=$2 WHERE id=$1`, [variantId, hidden]);
}

export async function setHidden(db: Db, id: string, hidden: boolean): Promise<void> {
  await db.query(`UPDATE product SET hidden=$2 WHERE id=$1`, [id, hidden]);
}

/** Owners cannot set stock below units held by live checkouts, or below zero (AD-4, INV-3). */
export async function setStock(db: Db, variantId: string, stock: number): Promise<void> {
  if (!Number.isInteger(stock) || stock < 0) throw new CatalogError("Stock cannot be negative.");
  await db.tx(async (t) => {
    const held = (
      await t.query<{ held: number }>(
        `SELECT COALESCE(SUM(quantity),0)::int AS held FROM reservation
         WHERE variant_id=$1 AND status='held' AND expires_at > now()`,
        [variantId],
      )
    ).rows[0].held;
    if (stock < held) {
      throw new CatalogError(`${held} unit${held === 1 ? " is" : "s are"} held by customers checking out; stock cannot go below that.`);
    }
    await t.query(`UPDATE variant SET stock=$2 WHERE id=$1`, [variantId, stock]);
  });
}
