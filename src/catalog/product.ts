import type { Db } from '../db/index.ts';
import type { CategorySlug } from './listing.ts';
import { inStock, toCategorySlug } from './listing.ts';
import type { PhotoRef } from './photos.ts';
import { newestPhoto } from './photos.ts';

export type ShopUnit = {
  id: number;
  // Empty for a product's only unit; E05 fills sizes in.
  sizeLabel: string;
  priceMinor: number;
  inStock: boolean;
};

// Everything a visible product's page shows.
export type ShopProductDetail = {
  id: number;
  slug: string;
  name: string;
  shortText: string;
  category: CategorySlug;
  // The newest photo, or null when the product has none.
  photo: PhotoRef | null;
  // Every unit, by id.
  units: ShopUnit[];
};

type ProductRow = { id: number; slug: string; name: string; short_text: string; hidden: number; category: string };

type UnitRow = { id: number; size_label: string; price_minor: number; stock: number };

// The visible product with this slug, or undefined when it is hidden or unknown.
export function getShopProduct(db: Db, slug: string): ShopProductDetail | undefined {
  const product = db
    .prepare(
      `SELECT p.id, p.slug, p.name, p.short_text, p.hidden, c.slug AS category
         FROM products p JOIN categories c ON c.id = p.category_id
        WHERE p.slug = ? AND p.hidden = 0`,
    )
    .get(slug) as ProductRow | undefined;
  if (product === undefined) return undefined;
  const hidden = product.hidden === 1;
  const units = db
    .prepare('SELECT id, size_label, price_minor, stock FROM sellable_units WHERE product_id = ? ORDER BY id')
    .all(product.id) as UnitRow[];
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    shortText: product.short_text,
    category: toCategorySlug(product.category),
    photo: newestPhoto(db, product.id),
    units: units.map((unit) => ({
      id: unit.id,
      sizeLabel: unit.size_label,
      priceMinor: unit.price_minor,
      inStock: inStock({ hidden }, { stock: unit.stock }),
    })),
  };
}
