import type { Db } from "@/modules/platform/db";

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
  variant_id: string;
  price_cents: number;
  stock: number;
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

const ADMIN_SELECT = `
  SELECT p.id, p.kind_id, p.name, p.description, p.photo_url, p.hidden,
         v.id AS variant_id, v.price_cents, v.stock,
         COALESCE((SELECT SUM(r.quantity) FROM reservation r
                   WHERE r.variant_id = v.id AND r.status = 'held' AND r.expires_at > now()), 0)::int AS held
  FROM product p JOIN variant v ON v.product_id = p.id`;

/** Back-office list. Owners only: callers must have passed requireOwner. */
export async function listAdminProducts(db: Db): Promise<AdminProduct[]> {
  return (await db.query<AdminProduct>(`${ADMIN_SELECT} ORDER BY p.created_at, p.name, v.sort`)).rows;
}

export async function getAdminProduct(db: Db, id: string): Promise<AdminProduct | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return (await db.query<AdminProduct>(`${ADMIN_SELECT} WHERE p.id = $1 ORDER BY v.sort LIMIT 1`, [id])).rows[0] ?? null;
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
    await t.query(`INSERT INTO variant (product_id, price_cents, stock) VALUES ($1,$2,$3)`, [
      p.rows[0].id,
      input.priceCents,
      input.stock,
    ]);
    return p.rows[0].id;
  });
}

export async function updateProduct(db: Db, id: string, input: Omit<ProductInput, "stock">): Promise<void> {
  validate({ ...input, stock: 0 });
  await db.tx(async (t) => {
    await t.query(
      `UPDATE product SET kind_id=$2, name=$3, description=$4, photo_url=COALESCE($5, photo_url) WHERE id=$1`,
      [id, input.kindId, input.name.trim(), input.description.trim(), input.photoUrl ?? null],
    );
    await t.query(`UPDATE variant SET price_cents=$2 WHERE product_id=$1`, [id, input.priceCents]);
  });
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
