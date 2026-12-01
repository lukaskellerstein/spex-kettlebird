import type { Db } from '../db/index.ts';

export type CategorySlug = 'green' | 'black' | 'oolong' | 'herbal' | 'teaware';

export type CategoryKind = 'tea' | 'teaware';

export type ShopProduct = {
  id: number;
  slug: string;
  name: string;
  inStock: boolean;
};

export type ShopCategory = {
  slug: CategorySlug;
  kind: CategoryKind;
  products: ShopProduct[];
};

const categorySlugs: readonly CategorySlug[] = ['green', 'black', 'oolong', 'herbal', 'teaware'];
const categoryKinds: readonly CategoryKind[] = ['tea', 'teaware'];

// The one answer to "is this in stock?" (AD-9): the product is visible and the
// unit has stock left. Every face uses this, never its own condition.
export function inStock(product: { hidden: boolean }, unit: { stock: number }): boolean {
  return !product.hidden && unit.stock > 0;
}

export function toCategorySlug(value: string): CategorySlug {
  const slug = categorySlugs.find((known) => known === value);
  if (slug === undefined) throw new Error(`unknown category slug in the data file: ${value}`);
  return slug;
}

function toCategoryKind(value: string): CategoryKind {
  const kind = categoryKinds.find((known) => known === value);
  if (kind === undefined) throw new Error(`unknown category kind in the data file: ${value}`);
  return kind;
}

type CategoryRow = { id: number; slug: string; kind: string };

type ProductUnitRow = {
  id: number;
  category_id: number;
  slug: string;
  name: string;
  hidden: number;
  stock: number | null;
};

export type ListShopCatalogOptions = {
  // The store's locale: names sort the way its shoppers read them.
  locale: string;
};

// Every category in position order, each with its visible products by name in
// the store locale's order (then by id). A product is in stock when any of its
// units is; no unit means out.
export function listShopCatalog(db: Db, { locale }: ListShopCatalogOptions): ShopCategory[] {
  const categoryRows = db
    .prepare('SELECT id, slug, kind FROM categories ORDER BY position')
    .all() as CategoryRow[];
  const productRows = db
    .prepare(
      `SELECT p.id, p.category_id, p.slug, p.name, p.hidden, u.stock
         FROM products p
         LEFT JOIN sellable_units u ON u.product_id = p.id
        WHERE p.hidden = 0
        ORDER BY p.id, u.id`,
    )
    .all() as ProductUnitRow[];

  const productsByCategory = new Map<number, ShopProduct[]>();
  const productsById = new Map<number, ShopProduct>();
  for (const row of productRows) {
    let product = productsById.get(row.id);
    if (product === undefined) {
      product = { id: row.id, slug: row.slug, name: row.name, inStock: false };
      productsById.set(row.id, product);
      const list = productsByCategory.get(row.category_id) ?? [];
      list.push(product);
      productsByCategory.set(row.category_id, list);
    }
    if (row.stock !== null && inStock({ hidden: row.hidden === 1 }, { stock: row.stock })) {
      product.inStock = true;
    }
  }

  const collator = new Intl.Collator(locale);
  const byName = (a: ShopProduct, b: ShopProduct): number => collator.compare(a.name, b.name) || a.id - b.id;
  return categoryRows.map((row) => ({
    slug: toCategorySlug(row.slug),
    kind: toCategoryKind(row.kind),
    products: (productsByCategory.get(row.id) ?? []).sort(byName),
  }));
}
