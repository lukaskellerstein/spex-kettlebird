import type { DatabaseSync } from 'node:sqlite';

/** The groups of the store, in the order a visitor sees them. */
export const KINDS = [
  { id: 'green', title: 'Green tea' },
  { id: 'black', title: 'Black tea' },
  { id: 'oolong', title: 'Oolong tea' },
  { id: 'herbal', title: 'Herbal tea' },
  { id: 'teaware', title: 'Teapots and cups' },
] as const;

export type Kind = (typeof KINDS)[number]['id'];

export function isKind(value: unknown): value is Kind {
  return KINDS.some((kind) => kind.id === value);
}

export type Product = {
  id: number;
  kind: Kind;
  name: string;
  description: string;
  priceCents: number;
  stock: number;
  /** File name in public/photos. */
  photo: string;
};

export type Group = {
  kind: Kind;
  title: string;
  products: Product[];
};

/** All products: what is in stock first, then by name. */
export function listProducts(db: DatabaseSync): Product[] {
  return db
    .prepare(
      `SELECT id, kind, name, description, price_cents AS priceCents, stock, photo
         FROM products
        ORDER BY stock = 0, name COLLATE NOCASE, id`,
    )
    .all() as Product[];
}

export function getProduct(db: DatabaseSync, id: number): Product | undefined {
  return db
    .prepare(
      `SELECT id, kind, name, description, price_cents AS priceCents, stock, photo
         FROM products
        WHERE id = ?`,
    )
    .get(id) as Product | undefined;
}

export function isInStock(product: Product): boolean {
  return product.stock > 0;
}

/** Puts products into the store groups, in store order. Leaves out empty groups. */
export function groupByKind(products: readonly Product[]): Group[] {
  return KINDS.map((kind) => ({
    kind: kind.id,
    title: kind.title,
    products: products.filter((product) => product.kind === kind.id),
  })).filter((group) => group.products.length > 0);
}
