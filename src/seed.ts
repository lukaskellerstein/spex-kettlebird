import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { transaction, type Database } from './db.ts';

/** One product in seed/catalog.json. */
export type SeedProduct = {
  slug: string;
  category: string;
  name: string;
  description: string;
  priceCents: number;
  stock: number;
  /** A file name in seed/photos/. */
  photo: string;
};

const PHOTO_TYPES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/**
 * Loads the sample products from seed/catalog.json, with their photos.
 * The store calls this once, when it makes a new database.
 */
export function seedCatalog(db: Database, seedDir: string): number {
  const { products } = JSON.parse(readFileSync(join(seedDir, 'catalog.json'), 'utf8')) as {
    products: SeedProduct[];
  };

  const categoryId = db.prepare('SELECT id FROM categories WHERE slug = ?');
  const insertPhoto = db.prepare('INSERT INTO photos (content_type, data) VALUES (?, ?)');
  const insertProduct = db.prepare(
    `INSERT INTO products (category_id, slug, name, description, price_cents, stock, photo_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  transaction(db, () => {
    for (const product of products) {
      const category = categoryId.get(product.category) as { id: number } | undefined;
      if (!category) {
        throw new Error(`Seed product "${product.slug}" has an unknown group "${product.category}".`);
      }
      const contentType = PHOTO_TYPES[extname(product.photo).toLowerCase()];
      if (!contentType) throw new Error(`Seed photo "${product.photo}" has an unknown file type.`);

      const photo = readFileSync(join(seedDir, 'photos', product.photo));
      const photoId = insertPhoto.run(contentType, photo).lastInsertRowid;
      insertProduct.run(
        category.id,
        product.slug,
        product.name,
        product.description,
        product.priceCents,
        product.stock,
        photoId,
      );
    }
  });
  return products.length;
}
