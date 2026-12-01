import type { DatabaseSync } from 'node:sqlite';

/** Product kinds in the fixed order they appear on the page. */
export const KINDS = [
  { kind: 'green', label: 'Green' },
  { kind: 'black', label: 'Black' },
  { kind: 'oolong', label: 'Oolong' },
  { kind: 'herbal', label: 'Herbal' },
  { kind: 'teaware', label: 'Teapots and cups' },
] as const;

export type Kind = (typeof KINDS)[number]['kind'];

export interface Product {
  id: number;
  kind: Kind;
  name: string;
  description: string;
  image: string;
  priceHalere: number;
  stock: number;
}

export interface Group {
  kind: Kind;
  label: string;
  products: Product[];
}

interface ProductRow {
  id: number;
  kind: Kind;
  name: string;
  description: string;
  image: string;
  price_halere: number;
  stock: number;
}

/** Returns the non-empty product groups in the fixed KINDS order. */
export function listGroups(db: DatabaseSync): Group[] {
  const rows = db
    .prepare(
      'SELECT id, kind, name, description, image, price_halere, stock FROM products ORDER BY id',
    )
    .all() as unknown as ProductRow[];

  const byKind = new Map<Kind, Product[]>();
  for (const row of rows) {
    const list = byKind.get(row.kind) ?? [];
    list.push(toProduct(row));
    byKind.set(row.kind, list);
  }

  const groups: Group[] = [];
  for (const { kind, label } of KINDS) {
    const products = byKind.get(kind);
    if (products && products.length > 0) groups.push({ kind, label, products });
  }
  return groups;
}

function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    description: row.description,
    image: row.image,
    priceHalere: row.price_halere,
    stock: row.stock,
  };
}

/** Reads the current rows for the given ids. Unknown ids are simply missing from the result. */
export function getProductsByIds(db: DatabaseSync, ids: readonly number[]): Map<number, Product> {
  const found = new Map<number, Product>();
  const wanted = [...new Set(ids)].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (wanted.length === 0) return found;
  const rows = db
    .prepare(
      `SELECT id, kind, name, description, image, price_halere, stock FROM products WHERE id IN (${wanted.map(() => '?').join(', ')})`,
    )
    .all(...wanted) as unknown as ProductRow[];
  for (const row of rows) found.set(row.id, toProduct(row));
  return found;
}

export function isInStock(product: Pick<Product, 'stock'>): boolean {
  return product.stock > 0;
}

const wholeCzk = new Intl.NumberFormat('cs-CZ', {
  style: 'currency',
  currency: 'CZK',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const fractionalCzk = new Intl.NumberFormat('cs-CZ', {
  style: 'currency',
  currency: 'CZK',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Formats a price in haléře as Czech koruna, e.g. 45000 -> "450 Kč". */
export function formatPrice(halere: number): string {
  if (!Number.isInteger(halere)) throw new TypeError(`Price must be whole haléře, got ${halere}`);
  return halere % 100 === 0 ? wholeCzk.format(halere / 100) : fractionalCzk.format(halere / 100);
}
