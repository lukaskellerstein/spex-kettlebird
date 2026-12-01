// Reads what the catalog page shows: the products in their groups, in order.
// The page gets only "in stock" or not, never the stock count.

import type { DatabaseSync } from 'node:sqlite';

export type CatalogProduct = {
  id: number;
  name: string;
  text: string;
  priceMinor: number;
  inStock: boolean;
  photoId: number | null;
};

export type CatalogGroup = {
  kind: string;
  label: string;
  products: CatalogProduct[];
};

export type Catalog = {
  currency: string;
  locale: string;
  /** Only groups with products, in the fixed kind order. */
  groups: CatalogGroup[];
};

type Row = {
  id: number;
  name: string;
  description: string;
  price_minor: number;
  stock: number;
  photo_id: number | null;
  kind: string;
  label: string;
};

export function readSetting(db: DatabaseSync, key: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) throw new Error(`The store setting "${key}" is missing from the data file.`);
  return row.value;
}

export function readCatalog(db: DatabaseSync): Catalog {
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.description, p.price_minor, p.stock, p.photo_id,
              k.code AS kind, k.label
         FROM products p
         JOIN kinds k ON k.code = p.kind
        ORDER BY k.position, p.name COLLATE NOCASE, p.id`,
    )
    .all() as Row[];

  const groups: CatalogGroup[] = [];
  for (const row of rows) {
    let group = groups.at(-1);
    if (!group || group.kind !== row.kind) {
      group = { kind: row.kind, label: row.label, products: [] };
      groups.push(group);
    }
    group.products.push({
      id: row.id,
      name: row.name,
      text: row.description,
      priceMinor: row.price_minor,
      inStock: row.stock > 0,
      photoId: row.photo_id,
    });
  }

  return { currency: readSetting(db, 'currency'), locale: readSetting(db, 'locale'), groups };
}
