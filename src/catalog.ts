import { tx, nowIso, type Db } from './db.ts';

export const CATEGORIES = [
  { key: 'green', label: 'Zelené čaje', group: 'tea' },
  { key: 'black', label: 'Černé čaje', group: 'tea' },
  { key: 'oolong', label: 'Oolongy', group: 'tea' },
  { key: 'herbal', label: 'Bylinné čaje', group: 'tea' },
  { key: 'teapot', label: 'Konvice', group: 'teaware' },
  { key: 'cup', label: 'Šálky', group: 'teaware' },
] as const;

export type Category = (typeof CATEGORIES)[number]['key'];
export type CategoryGroup = (typeof CATEGORIES)[number]['group'];

/** Teas come in these sizes. Teapots and cups have no size (null). */
export const TEA_SIZES = [50, 100, 250] as const;

export function isCategory(value: string): value is Category {
  return CATEGORIES.some((c) => c.key === value);
}

export function categoryLabel(category: Category): string {
  return CATEGORIES.find((c) => c.key === category)!.label;
}

export function categoryGroup(category: Category): CategoryGroup {
  return CATEGORIES.find((c) => c.key === category)!.group;
}

/** The size slots a product of this category has: [50, 100, 250] or [null]. */
export function sizeSlots(category: Category): (number | null)[] {
  return categoryGroup(category) === 'tea' ? [...TEA_SIZES] : [null];
}

export type Product = {
  id: number;
  category: Category;
  name: string;
  description: string;
  photoId: number | null;
  visible: boolean;
  createdAt: string;
  updatedAt: string;
};

export type Variant = {
  id: number;
  productId: number;
  sizeGrams: number | null;
  price: number;
  stock: number;
  active: boolean;
};

export type ProductWithVariants = Product & { variants: Variant[] };

type ProductRow = {
  id: number;
  category: Category;
  name: string;
  description: string;
  photo_id: number | null;
  visible: number;
  created_at: string;
  updated_at: string;
};

type VariantRow = {
  id: number;
  product_id: number;
  size_grams: number | null;
  price: number;
  stock: number;
  active: number;
};

function toProduct(r: ProductRow): Product {
  return {
    id: r.id,
    category: r.category,
    name: r.name,
    description: r.description,
    photoId: r.photo_id,
    visible: r.visible === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toVariant(r: VariantRow): Variant {
  return {
    id: r.id,
    productId: r.product_id,
    sizeGrams: r.size_grams,
    price: r.price,
    stock: r.stock,
    active: r.active === 1,
  };
}

const CATEGORY_ORDER = `CASE category ${CATEGORIES.map((c, i) => `WHEN '${c.key}' THEN ${i}`).join(' ')} END`;

function variantsFor(db: Db, productIds: number[]): Map<number, Variant[]> {
  const map = new Map<number, Variant[]>();
  if (productIds.length === 0) return map;
  const rows = db
    .prepare(
      `SELECT * FROM variants WHERE product_id IN (${productIds.map(() => '?').join(',')})
       ORDER BY product_id, size_grams`,
    )
    .all(...productIds) as VariantRow[];
  for (const row of rows) {
    const v = toVariant(row);
    if (!map.has(v.productId)) map.set(v.productId, []);
    map.get(v.productId)!.push(v);
  }
  return map;
}

/** Products in category order, then by name. The store passes includeHidden=false. */
export function listProducts(db: Db, options: { includeHidden: boolean }): ProductWithVariants[] {
  const rows = db
    .prepare(
      `SELECT * FROM products ${options.includeHidden ? '' : 'WHERE visible = 1'}
       ORDER BY ${CATEGORY_ORDER}, name COLLATE NOCASE`,
    )
    .all() as ProductRow[];
  const products = rows.map(toProduct);
  const variants = variantsFor(
    db,
    products.map((p) => p.id),
  );
  return products.map((p) => ({ ...p, variants: variants.get(p.id) ?? [] }));
}

export function getProduct(db: Db, id: number): ProductWithVariants | null {
  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined;
  if (!row) return null;
  const product = toProduct(row);
  return { ...product, variants: variantsFor(db, [id]).get(id) ?? [] };
}

/** Variants a customer can buy now: the size is on sale and the product is not hidden. */
export function sellableVariants(product: ProductWithVariants): Variant[] {
  if (!product.visible) return [];
  return product.variants.filter((v) => v.active);
}

export function lowestPrice(product: ProductWithVariants): number | null {
  const prices = sellableVariants(product).map((v) => v.price);
  return prices.length ? Math.min(...prices) : null;
}

export function inStock(product: ProductWithVariants): boolean {
  return sellableVariants(product).some((v) => v.stock > 0);
}

export type VariantWithProduct = Variant & { product: Product };

export function getVariants(db: Db, ids: number[]): Map<number, VariantWithProduct> {
  const out = new Map<number, VariantWithProduct>();
  if (ids.length === 0) return out;
  const rows = db
    .prepare(`SELECT * FROM variants WHERE id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids) as VariantRow[];
  for (const row of rows) {
    const variant = toVariant(row);
    const productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(variant.productId) as ProductRow;
    out.set(variant.id, { ...variant, product: toProduct(productRow) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Back office: saving products

export type VariantInput = {
  sizeGrams: number | null;
  active: boolean;
  price: number;
  /** Stock that the owner typed. */
  stock: number;
  /** Stock that the edit form showed. With it, only the difference (stock − stockShown) is applied. */
  stockShown: number | null;
};

export type ProductInput = {
  category: Category;
  name: string;
  description: string;
  visible: boolean;
  variants: VariantInput[];
  photo: { mime: string; data: Uint8Array } | null;
  removePhoto: boolean;
};

export function saveProduct(db: Db, input: ProductInput, existingId: number | null): number {
  return tx(db, () => {
    const now = nowIso();
    let id: number;
    let oldPhotoId: number | null = null;
    if (existingId === null) {
      const r = db
        .prepare(
          `INSERT INTO products (category, name, description, visible, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(input.category, input.name, input.description, input.visible ? 1 : 0, now, now);
      id = Number(r.lastInsertRowid);
    } else {
      id = existingId;
      const row = db.prepare('SELECT photo_id FROM products WHERE id = ?').get(id) as { photo_id: number | null };
      oldPhotoId = row.photo_id;
      db.prepare(
        `UPDATE products SET category = ?, name = ?, description = ?, visible = ?, updated_at = ? WHERE id = ?`,
      ).run(input.category, input.name, input.description, input.visible ? 1 : 0, now, id);
    }

    if (input.photo || input.removePhoto) {
      let newPhotoId: number | null = null;
      if (input.photo) {
        const r = db
          .prepare('INSERT INTO photos (mime, data, created_at) VALUES (?, ?, ?)')
          .run(input.photo.mime, input.photo.data, now);
        newPhotoId = Number(r.lastInsertRowid);
      }
      db.prepare('UPDATE products SET photo_id = ? WHERE id = ?').run(newPhotoId, id);
      if (oldPhotoId !== null) db.prepare('DELETE FROM photos WHERE id = ?').run(oldPhotoId);
    }

    const slots = sizeSlots(input.category);
    for (const v of input.variants) {
      if (!slots.includes(v.sizeGrams)) throw new Error(`Size ${v.sizeGrams} does not fit ${input.category}`);
      const existing = db
        .prepare('SELECT id, stock FROM variants WHERE product_id = ? AND size_grams IS ?')
        .get(id, v.sizeGrams) as { id: number; stock: number } | undefined;
      if (existing) {
        // Stock = what we can still sell; paid and pending orders are already taken out.
        // The owner's change is applied as a difference to the number the form showed,
        // so sales made while the form was open, and holds that come back later, stay correct.
        const stock =
          v.stockShown === null ? v.stock : Math.max(0, existing.stock + (v.stock - v.stockShown));
        db.prepare('UPDATE variants SET price = ?, stock = ?, active = ? WHERE id = ?').run(
          v.price,
          stock,
          v.active ? 1 : 0,
          existing.id,
        );
      } else {
        db.prepare('INSERT INTO variants (product_id, size_grams, price, stock, active) VALUES (?, ?, ?, ?, ?)').run(
          id,
          v.sizeGrams,
          v.price,
          v.stock,
          v.active ? 1 : 0,
        );
      }
    }
    return id;
  });
}

export function getPhoto(db: Db, id: number): { mime: string; data: Uint8Array } | null {
  const row = db.prepare('SELECT mime, data FROM photos WHERE id = ?').get(id) as
    | { mime: string; data: Uint8Array }
    | undefined;
  return row ?? null;
}

/** Detects JPEG, PNG and WebP by their first bytes. Anything else is refused. */
export function detectImageType(data: Uint8Array): string | null {
  const b = data;
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return 'image/png';
  if (
    b.length > 12 &&
    String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!) === 'RIFF' &&
    String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}
