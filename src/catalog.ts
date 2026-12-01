import type { DatabaseSync } from 'node:sqlite';

export type Kind = 'green' | 'black' | 'oolong' | 'herbal' | 'teaware';

export interface KindInfo {
  kind: Kind;
  heading: string;
  menuLabel: string;
  anchor: string;
}

// The groups, in the order the page shows them.
export const KINDS: readonly KindInfo[] = [
  { kind: 'green', heading: 'Zelené čaje', menuLabel: 'Zelené', anchor: 'zelene' },
  { kind: 'black', heading: 'Černé čaje', menuLabel: 'Černé', anchor: 'cerne' },
  { kind: 'oolong', heading: 'Oolongy', menuLabel: 'Oolongy', anchor: 'oolongy' },
  { kind: 'herbal', heading: 'Bylinné čaje', menuLabel: 'Bylinné', anchor: 'bylinne' },
  { kind: 'teaware', heading: 'Konvice a šálky', menuLabel: 'Konvice a šálky', anchor: 'konvice-a-salky' },
];

export interface Product {
  id: number;
  slug: string;
  kind: Kind;
  name: string;
  description: string;
  priceHalere: number;
  packGrams: number | null;
  stock: number;
}

export type NewProduct = Omit<Product, 'id'>;

export interface CatalogGroup {
  info: KindInfo;
  products: Product[];
}

interface ProductRow {
  id: number;
  slug: string;
  kind: Kind;
  name: string;
  description: string;
  price_halere: number;
  pack_grams: number | null;
  stock: number;
}

export function listProducts(db: DatabaseSync): Product[] {
  const rows = db
    .prepare('SELECT id, slug, kind, name, description, price_halere, pack_grams, stock FROM products')
    .all() as unknown as ProductRow[];
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    kind: r.kind,
    name: r.name,
    description: r.description,
    priceHalere: r.price_halere,
    packGrams: r.pack_grams,
    stock: r.stock,
  }));
}

export function insertProducts(db: DatabaseSync, items: readonly NewProduct[]): void {
  const insert = db.prepare(
    `INSERT INTO products (slug, kind, name, description, price_halere, pack_grams, stock)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  db.exec('BEGIN');
  try {
    for (const p of items) {
      insert.run(p.slug, p.kind, p.name, p.description, p.priceHalere, p.packGrams, p.stock);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const czechOrder = new Intl.Collator('cs');

export function groupCatalog(products: readonly Product[]): CatalogGroup[] {
  return KINDS.map((info) => ({
    info,
    products: products.filter((p) => p.kind === info.kind).sort((a, b) => czechOrder.compare(a.name, b.name)),
  })).filter((group) => group.products.length > 0);
}
