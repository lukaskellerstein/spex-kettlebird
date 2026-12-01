import type { DatabaseSync } from 'node:sqlite';
import { t } from './texts.ts';
import { transaction } from './transaction.ts';

/** The kinds, in the order of the store page (spec 001, A3 and D3). */
export const KINDS = ['green', 'black', 'oolong', 'herbal', 'teaware'] as const;
export type Kind = (typeof KINDS)[number];

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'] as const;

export type Photo = { bytes: Uint8Array; type: string };

/** The sizes of a tea, in grams (spec 005, A1). Teapots and cups have none. */
export const SIZES = [50, 100, 250] as const;
export type Grams = (typeof SIZES)[number];

/** One size of a tea. `price` null: the size is not for sale yet (spec 005, A3). */
export type Size = { grams: Grams; price: number | null; stock: number };

/** Price and stock for some sizes of a tea. A size left out has no price and stock 0. */
export type SizeValues = Partial<Record<Grams, { price: number | null; stock: number }>>;

/** Teas have sizes. Teapots and cups have one price and one stock (spec 005, A1). */
export function hasSizes(kind: Kind): boolean {
  return kind !== 'teaware';
}

export type NewProduct = {
  name: string;
  kind: Kind;
  description: string;
  /**
   * Whole koruny, with all tax. A teapot or cup: its one price and stock. A tea with no
   * `sizes`: the price and stock of its 100 g size, as in the upgrade (spec 005, D1).
   */
  price?: number;
  stock?: number;
  /** A tea only: the price and stock of each size. */
  sizes?: SizeValues;
  photo?: Photo | null;
  hidden?: boolean;
};

export type StoreProduct = {
  id: number;
  name: string;
  kind: Kind;
  description: string;
  price: number;
  stock: number;
  hasPhoto: boolean;
  /** Goes up with each new photo, so a new photo gets a new URL. */
  photoVersion: number;
  /** A tea: its sizes that have a price, smallest first. A teapot or cup: none. */
  sizes: PricedSize[];
};

/** A size of a tea that has a price, so it shows in the store (spec 005, A3). */
export type PricedSize = { grams: Grams; price: number; stock: number };

/** Schema step 8: a version for each photo. A new photo gets a new URL, so no browser shows an old one. */
export function addPhotoVersion(db: DatabaseSync): void {
  db.exec('ALTER TABLE products ADD COLUMN photo_version INTEGER NOT NULL DEFAULT 1');
}

/**
 * Schema step 13: the sizes of each tea, each with its own price and stock (spec 005, A1).
 * The old price and stock of each tea become its 100 g size. The 50 g and 250 g sizes get
 * no price and stock 0 (spec 005, A2 and D1). Teapots and cups get no sizes.
 */
export function createProductSizes(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE product_sizes (
      product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
      grams INTEGER NOT NULL CHECK (grams IN (50, 100, 250)),
      price INTEGER CHECK (price IS NULL OR price >= 0),
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      PRIMARY KEY (product_id, grams)
    ) STRICT;
    INSERT INTO product_sizes (product_id, grams, price, stock)
      SELECT id, 100, price, stock FROM products WHERE kind <> 'teaware';
    INSERT INTO product_sizes (product_id, grams, price, stock)
      SELECT p.id, g.column1, NULL, 0 FROM products p, (VALUES (50), (250)) g WHERE p.kind <> 'teaware';
  `);
}

/** Schema step 1: the products, with their photos inside the data file (spec 001, D2). */
export function createProductsTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE products (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('green', 'black', 'oolong', 'herbal', 'teaware')),
      description TEXT NOT NULL DEFAULT '',
      price INTEGER NOT NULL CHECK (price >= 0),
      stock INTEGER NOT NULL CHECK (stock >= 0),
      photo BLOB,
      photo_type TEXT,
      hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
      CHECK ((photo IS NULL) = (photo_type IS NULL))
    ) STRICT
  `);
}

function isWholeAtLeastZero(n: number): boolean {
  return Number.isSafeInteger(n) && n >= 0;
}

/** All three sizes of a tea, checked. A size left out gets no price and stock 0. */
function sizesFrom(values: SizeValues): Size[] {
  for (const key of Object.keys(values)) {
    if (!(SIZES as readonly number[]).includes(Number(key))) throw new Error(t.invalidSize(key));
  }
  return SIZES.map((grams) => {
    const { price = null, stock = 0 } = values[grams] ?? {};
    if (price !== null && !isWholeAtLeastZero(price)) throw new Error(t.invalidPrice);
    if (!isWholeAtLeastZero(stock)) throw new Error(t.invalidStock);
    return { grams, price, stock };
  });
}

function writeSizes(db: DatabaseSync, productId: number, sizes: Size[]): void {
  if (sizes.length === 0) return;
  const row = db.prepare(
    `INSERT INTO product_sizes (product_id, grams, price, stock) VALUES (?, ?, ?, ?)
     ON CONFLICT (product_id, grams) DO UPDATE SET price = excluded.price, stock = excluded.stock`,
  );
  for (const s of sizes) row.run(productId, s.grams, s.price, s.stock);
}

export function addProduct(db: DatabaseSync, p: NewProduct): number {
  if (!KINDS.includes(p.kind)) throw new Error(t.invalidKind(String(p.kind)));
  const price = p.price ?? (hasSizes(p.kind) ? 0 : NaN);
  const stock = p.stock ?? 0;
  if (!isWholeAtLeastZero(price)) throw new Error(t.invalidPrice);
  if (!isWholeAtLeastZero(stock)) throw new Error(t.invalidStock);
  if (p.sizes && !hasSizes(p.kind)) throw new Error(t.teawareHasNoSizes);
  const sizes = hasSizes(p.kind) ? sizesFrom(p.sizes ?? { 100: { price: p.price ?? null, stock } }) : [];
  if (p.photo && !(PHOTO_TYPES as readonly string[]).includes(p.photo.type)) {
    throw new Error(t.invalidPhotoType(p.photo.type));
  }
  return transaction(db, () => {
    const result = db
      .prepare(
        `INSERT INTO products (name, kind, description, price, stock, photo, photo_type, hidden)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        p.name,
        p.kind,
        p.description,
        price,
        stock,
        p.photo?.bytes ?? null,
        p.photo?.type ?? null,
        p.hidden ? 1 : 0,
      );
    const id = Number(result.lastInsertRowid);
    writeSizes(db, id, sizes);
    return id;
  });
}

/** The sizes of a product, smallest first. A teapot or cup has none. */
export function sizesOf(db: DatabaseSync, productId: number): Size[] {
  return db
    .prepare('SELECT grams, price, stock FROM product_sizes WHERE product_id = ? ORDER BY grams')
    .all(productId)
    .map((r) => ({ grams: Number(r.grams) as Grams, price: r.price === null ? null : Number(r.price), stock: Number(r.stock) }));
}

/** Hides a product or shows it again (spec 003, A8). False: no such product. */
export function setHidden(db: DatabaseSync, id: number, hidden: boolean): boolean {
  return Number(db.prepare('UPDATE products SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id).changes) > 0;
}

export function countProducts(db: DatabaseSync): number {
  return Number(db.prepare('SELECT count(*) AS n FROM products').get()?.n ?? 0);
}

const byName = new Intl.Collator('cs').compare;

/**
 * The products for sale: not hidden, by kind in the store order, then by name in Czech order.
 * A tea with no priced size is left out (spec 005, A3).
 */
export function storeProducts(db: DatabaseSync): StoreProduct[] {
  const rows = db
    .prepare(
      `SELECT id, name, kind, description, price, stock, photo IS NOT NULL AS has_photo, photo_version
       FROM products WHERE hidden = 0`,
    )
    .all();
  return rows
    .map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      kind: r.kind as Kind,
      description: String(r.description),
      price: Number(r.price),
      stock: Number(r.stock),
      hasPhoto: r.has_photo === 1,
      photoVersion: Number(r.photo_version),
      sizes: pricedSizes(db, Number(r.id)),
    }))
    .filter((p) => !hasSizes(p.kind) || p.sizes.length > 0)
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || byName(a.name, b.name));
}

/** The sizes of a tea that have a price. A size with no price does not show (spec 005, A3). */
function pricedSizes(db: DatabaseSync, productId: number): PricedSize[] {
  return sizesOf(db, productId).flatMap((s) => (s.price === null ? [] : [{ ...s, price: s.price }]));
}

/** `sizes`: every size of a tea, priced or not. A teapot or cup: none. */
export type AdminProduct = Omit<StoreProduct, 'sizes'> & { hidden: boolean; sizes: Size[] };

const ADMIN_COLUMNS = 'id, name, kind, description, price, stock, photo IS NOT NULL AS has_photo, photo_version, hidden';

function adminRow(r: Record<string, unknown>): AdminProduct {
  return {
    id: Number(r.id),
    name: String(r.name),
    kind: r.kind as Kind,
    description: String(r.description),
    price: Number(r.price),
    stock: Number(r.stock),
    hasPhoto: r.has_photo === 1,
    photoVersion: Number(r.photo_version),
    hidden: r.hidden === 1,
    sizes: [],
  };
}

/** Every product, the hidden ones too, in the order of the store page (spec 003, A5). */
export function allProducts(db: DatabaseSync): AdminProduct[] {
  return db
    .prepare(`SELECT ${ADMIN_COLUMNS} FROM products`)
    .all()
    .map((r) => withSizes(db, adminRow(r)))
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || byName(a.name, b.name));
}

/** One product, hidden or not. */
export function adminProduct(db: DatabaseSync, id: number): AdminProduct | undefined {
  const row = db.prepare(`SELECT ${ADMIN_COLUMNS} FROM products WHERE id = ?`).get(id);
  return row ? withSizes(db, adminRow(row)) : undefined;
}

function withSizes(db: DatabaseSync, p: AdminProduct): AdminProduct {
  return { ...p, sizes: sizesOf(db, p.id) };
}

/**
 * `photo` undefined: the photo stays as it is. A tea: `sizes` sets every size. A tea with
 * only `price` and `stock`: they are its 100 g size (spec 005, D1).
 */
export type ProductChange = Pick<NewProduct, 'name' | 'kind' | 'description' | 'price' | 'stock' | 'sizes'> & { photo?: Photo };

/** Changes name, kind, text, price, stock and photo of a product (spec 003, A6). False: no such product. */
export function updateProduct(db: DatabaseSync, id: number, p: ProductChange): boolean {
  if (!KINDS.includes(p.kind)) throw new Error(t.invalidKind(String(p.kind)));
  const price = p.price ?? (hasSizes(p.kind) ? 0 : NaN);
  const stock = p.stock ?? 0;
  if (!isWholeAtLeastZero(price)) throw new Error(t.invalidPrice);
  if (!isWholeAtLeastZero(stock)) throw new Error(t.invalidStock);
  if (p.sizes && !hasSizes(p.kind)) throw new Error(t.teawareHasNoSizes);
  const sizes = hasSizes(p.kind) ? sizesFrom(p.sizes ?? { 100: { price: p.price ?? null, stock } }) : [];
  if (p.photo && !(PHOTO_TYPES as readonly string[]).includes(p.photo.type)) {
    throw new Error(t.invalidPhotoType(p.photo.type));
  }
  return transaction(db, () => {
    const result = p.photo
      ? db
          .prepare(
            `UPDATE products SET name = ?, kind = ?, description = ?, price = ?, stock = ?,
               photo = ?, photo_type = ?, photo_version = photo_version + 1 WHERE id = ?`,
          )
          .run(p.name, p.kind, p.description, price, stock, p.photo.bytes, p.photo.type, id)
      : db
          .prepare('UPDATE products SET name = ?, kind = ?, description = ?, price = ?, stock = ? WHERE id = ?')
          .run(p.name, p.kind, p.description, price, stock, id);
    const found = Number(result.changes) > 0;
    if (found) writeSizes(db, id, sizes);
    return found;
  });
}

/** The photo of a product for sale. A hidden product, or one with no photo, gives undefined. */
export function storePhoto(db: DatabaseSync, id: number): Photo | undefined {
  const row = db
    .prepare('SELECT photo, photo_type FROM products WHERE id = ? AND hidden = 0 AND photo IS NOT NULL')
    .get(id);
  if (!row) return undefined;
  return { bytes: row.photo as Uint8Array, type: String(row.photo_type) };
}
