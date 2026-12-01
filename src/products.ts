import type { DatabaseSync } from 'node:sqlite';
import { t } from './texts.ts';

/** The kinds, in the order of the store page (spec 001, A3 and D3). */
export const KINDS = ['green', 'black', 'oolong', 'herbal', 'teaware'] as const;
export type Kind = (typeof KINDS)[number];

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'] as const;

export type Photo = { bytes: Uint8Array; type: string };

export type NewProduct = {
  name: string;
  kind: Kind;
  description: string;
  /** Whole koruny, with all tax. */
  price: number;
  stock: number;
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
};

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

export function addProduct(db: DatabaseSync, p: NewProduct): number {
  if (!KINDS.includes(p.kind)) throw new Error(t.invalidKind(String(p.kind)));
  if (!isWholeAtLeastZero(p.price)) throw new Error(t.invalidPrice);
  if (!isWholeAtLeastZero(p.stock)) throw new Error(t.invalidStock);
  if (p.photo && !(PHOTO_TYPES as readonly string[]).includes(p.photo.type)) {
    throw new Error(t.invalidPhotoType(p.photo.type));
  }
  const result = db
    .prepare(
      `INSERT INTO products (name, kind, description, price, stock, photo, photo_type, hidden)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      p.name,
      p.kind,
      p.description,
      p.price,
      p.stock,
      p.photo?.bytes ?? null,
      p.photo?.type ?? null,
      p.hidden ? 1 : 0,
    );
  return Number(result.lastInsertRowid);
}

/** Hides a product or shows it again (spec 003, A8). False: no such product. */
export function setHidden(db: DatabaseSync, id: number, hidden: boolean): boolean {
  return Number(db.prepare('UPDATE products SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id).changes) > 0;
}

export function countProducts(db: DatabaseSync): number {
  return Number(db.prepare('SELECT count(*) AS n FROM products').get()?.n ?? 0);
}

const byName = new Intl.Collator('cs').compare;

/** The products for sale: not hidden, by kind in the store order, then by name in Czech order. */
export function storeProducts(db: DatabaseSync): StoreProduct[] {
  const rows = db
    .prepare(
      `SELECT id, name, kind, description, price, stock, photo IS NOT NULL AS has_photo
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
    }))
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || byName(a.name, b.name));
}

export type AdminProduct = StoreProduct & { hidden: boolean };

/** Every product, the hidden ones too, in the order of the store page (spec 003, A5). */
export function allProducts(db: DatabaseSync): AdminProduct[] {
  const rows = db
    .prepare('SELECT id, name, kind, description, price, stock, photo IS NOT NULL AS has_photo, hidden FROM products')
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
      hidden: r.hidden === 1,
    }))
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || byName(a.name, b.name));
}

/** The photo of a product for sale. A hidden product, or one with no photo, gives undefined. */
export function storePhoto(db: DatabaseSync, id: number): Photo | undefined {
  const row = db
    .prepare('SELECT photo, photo_type FROM products WHERE id = ? AND hidden = 0 AND photo IS NOT NULL')
    .get(id);
  if (!row) return undefined;
  return { bytes: row.photo as Uint8Array, type: String(row.photo_type) };
}
