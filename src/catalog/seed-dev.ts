import type { Db } from '../db/index.ts';
import { tx } from '../db/index.ts';
import type { CategorySlug } from './listing.ts';

type SeedProduct = {
  kind: CategorySlug;
  slug: string;
  name: string;
  priceMinor: number;
  stock: number;
  hidden?: boolean;
};

// Development data: every kind has a visible product, one visible product is
// out of stock, and one product is hidden. Each product has one unit with an
// empty size label (sizes come in E05).
const seedProducts: readonly SeedProduct[] = [
  { kind: 'green', slug: 'sencha-kagoshima', name: 'Sencha Kagoshima', priceMinor: 1290, stock: 12 },
  { kind: 'green', slug: 'dragon-well', name: 'Dragon Well', priceMinor: 1590, stock: 0 },
  { kind: 'black', slug: 'assam-tgfop', name: 'Assam TGFOP', priceMinor: 990, stock: 20 },
  { kind: 'black', slug: 'darjeeling-first-flush', name: 'Darjeeling First Flush', priceMinor: 1890, stock: 6 },
  { kind: 'black', slug: 'lapsang-souchong', name: 'Lapsang Souchong', priceMinor: 1190, stock: 4, hidden: true },
  { kind: 'oolong', slug: 'tie-guan-yin', name: 'Tie Guan Yin', priceMinor: 1690, stock: 8 },
  { kind: 'oolong', slug: 'oriental-beauty', name: 'Oriental Beauty', priceMinor: 2190, stock: 3 },
  { kind: 'herbal', slug: 'rooibos-vanilla', name: 'Rooibos Vanilla', priceMinor: 890, stock: 15 },
  { kind: 'herbal', slug: 'chamomile-blossom', name: 'Chamomile Blossom', priceMinor: 790, stock: 9 },
  { kind: 'teaware', slug: 'cast-iron-teapot', name: 'Cast Iron Teapot', priceMinor: 4900, stock: 2 },
  { kind: 'teaware', slug: 'porcelain-cup-pair', name: 'Porcelain Cup Pair', priceMinor: 2400, stock: 5 },
];

// Adds each seed product, with its unit, unless a product with its slug exists.
export function seedDevCatalog(db: Db): { added: number } {
  const findProduct = db.prepare('SELECT id FROM products WHERE slug = ?');
  const insertProduct = db.prepare(
    `INSERT INTO products (category_id, slug, name, hidden)
     VALUES ((SELECT id FROM categories WHERE slug = ?), ?, ?, ?)`,
  );
  const insertUnit = db.prepare(
    "INSERT INTO sellable_units (product_id, size_label, price_minor, stock) VALUES (?, '', ?, ?)",
  );

  return tx(db, () => {
    let added = 0;
    for (const seed of seedProducts) {
      if (findProduct.get(seed.slug) !== undefined) continue;
      const { lastInsertRowid } = insertProduct.run(seed.kind, seed.slug, seed.name, seed.hidden === true ? 1 : 0);
      insertUnit.run(lastInsertRowid, seed.priceMinor, seed.stock);
      added += 1;
    }
    return { added };
  });
}
