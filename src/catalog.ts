// Categories, products, sizes, stock and photos.

import { type Db, now } from './db.ts';
import { slugify } from './format.ts';

/** The sizes a tea is sold in. Teapots and cups have one size: 0. */
export const TEA_SIZES = [50, 100, 250] as const;

/** At or below this stock, the store shows "Only N left". */
export const LOW_STOCK = 5;

export interface Category {
  id: number;
  name: string;
  slug: string;
  has_sizes: number;
  sort: number;
}

export interface Product {
  id: number;
  category_id: number;
  name: string;
  slug: string;
  description: string;
  photo_id: number | null;
  hidden: number;
  created_at: string;
  updated_at: string;
}

export interface Variant {
  id: number;
  product_id: number;
  size_grams: number;
  price: number;
  stock: number;
  active: number;
}

export interface ProductFull extends Product {
  category: Category;
  variants: Variant[];
}

export function categories(db: Db): Category[] {
  return db.all<Category>('SELECT * FROM categories ORDER BY sort, name');
}

export function sizesFor(category: Pick<Category, 'has_sizes'>): number[] {
  return category.has_sizes ? [...TEA_SIZES] : [0];
}

function withVariants(db: Db, products: Product[], onlyActive: boolean): ProductFull[] {
  const cats = new Map(categories(db).map((c) => [c.id, c]));
  return products.map((p) => ({
    ...p,
    category: cats.get(p.category_id)!,
    variants: db.all<Variant>(
      `SELECT * FROM variants WHERE product_id = ? ${onlyActive ? 'AND active = 1' : ''} ORDER BY size_grams`,
      p.id,
    ),
  }));
}

// ---- Store side ----

/** Visible products that have at least one size for sale, grouped by category. */
export function storeCatalog(db: Db): { category: Category; products: ProductFull[] }[] {
  const products = withVariants(
    db,
    db.all<Product>(
      `SELECT p.* FROM products p
       WHERE p.hidden = 0 AND EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.active = 1)
       ORDER BY p.name`,
    ),
    true,
  );
  return categories(db)
    .map((category) => ({ category, products: products.filter((p) => p.category_id === category.id) }))
    .filter((g) => g.products.length > 0);
}

export function storeProduct(db: Db, slug: string): ProductFull | undefined {
  const p = db.get<Product>('SELECT * FROM products WHERE slug = ? AND hidden = 0', slug);
  if (!p) return undefined;
  const [full] = withVariants(db, [p], true);
  return full!.variants.length ? full : undefined;
}

// ---- Back office side ----

export function allProducts(db: Db): ProductFull[] {
  return withVariants(
    db,
    db.all<Product>(
      `SELECT p.* FROM products p JOIN categories c ON c.id = p.category_id
       ORDER BY p.hidden, c.sort, p.name`,
    ),
    false,
  );
}

export function productById(db: Db, id: number): ProductFull | undefined {
  const p = db.get<Product>('SELECT * FROM products WHERE id = ?', id);
  return p ? withVariants(db, [p], false)[0] : undefined;
}

export interface VariantInput {
  sizeGrams: number;
  price: number;
  /** The stock the admin typed. */
  stock: number;
  /** The stock the admin saw when the form opened. Used to apply only the change. */
  stockBefore: number | null;
  active: boolean;
}

export interface ProductInput {
  name: string;
  categoryId: number;
  description: string;
  hidden: boolean;
  variants: VariantInput[];
}

function uniqueSlug(db: Db, name: string): string {
  const base = slugify(name);
  let slug = base;
  for (let i = 2; db.get('SELECT 1 FROM products WHERE slug = ?', slug); i++) slug = `${base}-${i}`;
  return slug;
}

export function createProduct(db: Db, input: ProductInput): number {
  return db.tx(() => {
    const t = now();
    const { id } = db.run(
      `INSERT INTO products (category_id, name, slug, description, hidden, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      input.categoryId,
      input.name,
      uniqueSlug(db, input.name),
      input.description,
      input.hidden ? 1 : 0,
      t,
      t,
    );
    saveVariants(db, id, input.variants);
    return id;
  });
}

export function updateProduct(db: Db, id: number, input: ProductInput): void {
  db.tx(() => {
    db.run(
      `UPDATE products SET category_id = ?, name = ?, description = ?, hidden = ?, updated_at = ? WHERE id = ?`,
      input.categoryId,
      input.name,
      input.description,
      input.hidden ? 1 : 0,
      now(),
      id,
    );
    saveVariants(db, id, input.variants);
  });
}

function saveVariants(db: Db, productId: number, variants: VariantInput[]): void {
  for (const v of variants) {
    const existing = db.get<Variant>(
      'SELECT * FROM variants WHERE product_id = ? AND size_grams = ?',
      productId,
      v.sizeGrams,
    );
    if (!existing) {
      db.run(
        'INSERT INTO variants (product_id, size_grams, price, stock, active) VALUES (?, ?, ?, ?, ?)',
        productId,
        v.sizeGrams,
        v.price,
        v.stock,
        v.active ? 1 : 0,
      );
      continue;
    }
    // Customers can buy while the form is open. So add only the change the
    // admin made, and keep what was sold in the meantime.
    const delta = v.stockBefore === null ? v.stock - existing.stock : v.stock - v.stockBefore;
    db.run(
      'UPDATE variants SET price = ?, stock = MAX(0, stock + ?), active = ? WHERE id = ?',
      v.price,
      delta,
      v.active ? 1 : 0,
      existing.id,
    );
  }
}

export function setPhoto(db: Db, productId: number, mime: string, data: Uint8Array): number {
  return db.tx(() => {
    const old = db.get<{ photo_id: number | null }>('SELECT photo_id FROM products WHERE id = ?', productId);
    const { id } = db.run('INSERT INTO photos (mime, data, created_at) VALUES (?, ?, ?)', mime, data, now());
    db.run('UPDATE products SET photo_id = ?, updated_at = ? WHERE id = ?', id, now(), productId);
    if (old?.photo_id) db.run('DELETE FROM photos WHERE id = ?', old.photo_id);
    return id;
  });
}

export function photo(db: Db, id: number): { mime: string; data: Uint8Array } | undefined {
  return db.get<{ mime: string; data: Uint8Array }>('SELECT mime, data FROM photos WHERE id = ?', id);
}

/** Returns the image type if the bytes are a JPEG, PNG or WebP image. */
export function imageType(data: Uint8Array): string | null {
  const b = Buffer.from(data.buffer, data.byteOffset, Math.min(data.length, 12));
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function addCategory(db: Db, name: string, hasSizes: boolean): number {
  const base = slugify(name);
  let slug = base;
  for (let i = 2; db.get('SELECT 1 FROM categories WHERE slug = ?', slug); i++) slug = `${base}-${i}`;
  const max = db.get<{ m: number | null }>('SELECT MAX(sort) AS m FROM categories')?.m ?? 0;
  return db.run('INSERT INTO categories (name, slug, has_sizes, sort) VALUES (?, ?, ?, ?)', name, slug, hasSizes ? 1 : 0, max + 10).id;
}

export function updateCategory(db: Db, id: number, name: string, sort: number): void {
  db.run('UPDATE categories SET name = ?, sort = ? WHERE id = ?', name, sort, id);
}
