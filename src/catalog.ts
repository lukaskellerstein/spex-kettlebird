import { transaction, type Db } from "./db.ts";

export type KindId = "green" | "black" | "oolong" | "herbal" | "teaware";
/** sized: sold in the SIZES below, each with its own price and stock. Otherwise one price and one stock. */
export type Kind = { id: KindId; name: string; sized: boolean };

/** The order here is the order on the store page. */
export const KINDS: readonly Kind[] = [
  { id: "green", name: "Green tea", sized: true },
  { id: "black", name: "Black tea", sized: true },
  { id: "oolong", name: "Oolong", sized: true },
  { id: "herbal", name: "Herbal", sized: true },
  { id: "teaware", name: "Teapots & cups", sized: false },
];

/** Tea sizes in grams. */
export const SIZES: readonly number[] = [50, 100, 250];

export function isSizedKind(id: KindId): boolean {
  return KINDS.find((k) => k.id === id)?.sized ?? false;
}

export function isKind(value: string): value is KindId {
  return KINDS.some((k) => k.id === value);
}

export function kindName(id: string): string {
  return KINDS.find((k) => k.id === id)?.name ?? id;
}

export type Variant = {
  id: number;
  productId: number;
  sizeGrams: number | null;
  priceCents: number;
  stock: number;
};

export type Product = {
  id: number;
  slug: string;
  name: string;
  kind: KindId;
  description: string;
  imageId: number | null;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
  /** Sorted: no size first, then smallest size first. */
  variants: Variant[];
};

type ProductRow = {
  id: number;
  slug: string;
  name: string;
  kind: string;
  description: string;
  image_id: number | null;
  hidden: number;
  created_at: string;
  updated_at: string;
};

type VariantRow = { id: number; product_id: number; size_grams: number | null; price_cents: number; stock: number };

function toVariant(r: VariantRow): Variant {
  return { id: r.id, productId: r.product_id, sizeGrams: r.size_grams, priceCents: r.price_cents, stock: r.stock };
}

function withVariants(db: Db, rows: ProductRow[]): Product[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const variantRows = db
    .prepare(
      `SELECT id, product_id, size_grams, price_cents, stock FROM variants
       WHERE product_id IN (${ids.map(() => "?").join(",")})
       ORDER BY product_id, IFNULL(size_grams, 0)`,
    )
    .all(...ids) as VariantRow[];
  const byProduct = new Map<number, Variant[]>();
  for (const v of variantRows) {
    const list = byProduct.get(v.product_id) ?? [];
    list.push(toVariant(v));
    byProduct.set(v.product_id, list);
  }
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    kind: (isKind(r.kind) ? r.kind : "teaware") as KindId,
    description: r.description,
    imageId: r.image_id,
    hidden: r.hidden === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    variants: byProduct.get(r.id) ?? [],
  }));
}

const KIND_ORDER_SQL = `CASE kind ${KINDS.map((k, i) => `WHEN '${k.id}' THEN ${i}`).join(" ")} ELSE 99 END`;

/** Products the customers can see, in store order. */
export function listVisibleProducts(db: Db): Product[] {
  const rows = db
    .prepare(`SELECT * FROM products WHERE hidden = 0 ORDER BY ${KIND_ORDER_SQL}, name COLLATE NOCASE`)
    .all() as ProductRow[];
  return withVariants(db, rows).filter((p) => p.variants.length > 0);
}

/** Every product, also hidden ones. For the back office. */
export function listAllProducts(db: Db): Product[] {
  const rows = db
    .prepare(`SELECT * FROM products ORDER BY ${KIND_ORDER_SQL}, name COLLATE NOCASE`)
    .all() as ProductRow[];
  return withVariants(db, rows);
}

export function getProduct(db: Db, id: number): Product | null {
  const row = db.prepare("SELECT * FROM products WHERE id = ?").get(id) as ProductRow | undefined;
  return row ? withVariants(db, [row])[0]! : null;
}

export function getProductBySlug(db: Db, slug: string): Product | null {
  const row = db.prepare("SELECT * FROM products WHERE slug = ?").get(slug) as ProductRow | undefined;
  return row ? withVariants(db, [row])[0]! : null;
}

/** A variant with what the basket and checkout need to know about its product. */
export type VariantInfo = Variant & {
  productName: string;
  slug: string;
  kind: KindId;
  hidden: boolean;
  imageId: number | null;
};

export function getVariants(db: Db, ids: number[]): Map<number, VariantInfo> {
  const map = new Map<number, VariantInfo>();
  if (ids.length === 0) return map;
  const rows = db
    .prepare(
      `SELECT v.id, v.product_id, v.size_grams, v.price_cents, v.stock,
              p.name AS product_name, p.slug, p.kind, p.hidden, p.image_id
       FROM variants v JOIN products p ON p.id = v.product_id
       WHERE v.id IN (${ids.map(() => "?").join(",")})`,
    )
    .all(...ids) as (VariantRow & {
    product_name: string;
    slug: string;
    kind: string;
    hidden: number;
    image_id: number | null;
  })[];
  for (const r of rows) {
    map.set(r.id, {
      ...toVariant(r),
      productName: r.product_name,
      slug: r.slug,
      kind: (isKind(r.kind) ? r.kind : "teaware") as KindId,
      hidden: r.hidden === 1,
      imageId: r.image_id,
    });
  }
  return map;
}

export function sizeLabel(sizeGrams: number | null): string {
  return sizeGrams === null ? "" : `${sizeGrams} g`;
}

/** "Sencha" or "Sencha, 100 g" */
export function itemName(productName: string, sizeGrams: number | null): string {
  return sizeGrams === null ? productName : `${productName}, ${sizeLabel(sizeGrams)}`;
}

export function inStock(p: Product): boolean {
  return p.variants.some((v) => v.stock > 0);
}

export function lowestPrice(p: Product): number {
  return Math.min(...p.variants.map((v) => v.priceCents));
}

export function getImage(db: Db, id: number): { contentType: string; data: Uint8Array } | null {
  const row = db.prepare("SELECT content_type, data FROM images WHERE id = ?").get(id) as
    | { content_type: string; data: Uint8Array }
    | undefined;
  return row ? { contentType: row.content_type, data: row.data } : null;
}

// ---- Changing products (back office, seed data, tests) ----

export type VariantInput = {
  sizeGrams: number | null;
  priceCents: number;
  stock: number;
  /**
   * The stock that the edit form showed for this size, if any. Orders take and
   * give back stock while the form is open. So a save adds only the owner's
   * change (stock - stockShown) to the stock now, and keeps what the orders did.
   * Without it, the save writes `stock` as it is.
   */
  stockShown?: number | null;
};

export type ProductInput = {
  name: string;
  kind: KindId;
  description: string;
  hidden: boolean;
  variants: VariantInput[];
};

export type ImageInput = { contentType: string; data: Uint8Array };

/** Teas need sizes from SIZES; teapots and cups need exactly one variant without a size. */
export function variantProblem(kind: KindId, variants: VariantInput[]): string | null {
  if (isSizedKind(kind)) {
    if (variants.length === 0) return "Give a price for at least one size.";
    const seen = new Set<number>();
    for (const v of variants) {
      if (v.sizeGrams === null || !SIZES.includes(v.sizeGrams)) return `Teas come in ${SIZES.map((g) => `${g} g`).join(", ")}.`;
      if (seen.has(v.sizeGrams)) return "Each size can be there only once.";
      seen.add(v.sizeGrams);
    }
  } else if (variants.length !== 1 || variants[0]!.sizeGrams !== null) {
    return "Teapots and cups have one price and one stock, without sizes.";
  }
  for (const v of variants) {
    if (!Number.isInteger(v.priceCents) || v.priceCents <= 0) return "Every price must be more than zero.";
    if (!Number.isInteger(v.stock) || v.stock < 0) return "Stock must be a whole number, 0 or more.";
  }
  return null;
}

function checkInput(input: ProductInput): void {
  const problem = variantProblem(input.kind, input.variants);
  if (problem) throw new Error(problem);
}

export function createProduct(db: Db, input: ProductInput, now: string, image?: ImageInput | null): number {
  checkInput(input);
  return transaction(db, () => {
    const slug = uniqueSlug(db, slugify(input.name), null);
    const id = Number(
      db
        .prepare(
          `INSERT INTO products (slug, name, kind, description, hidden, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(slug, input.name, input.kind, input.description, input.hidden ? 1 : 0, now, now).lastInsertRowid,
    );
    saveVariants(db, id, input.variants);
    if (image) setProductImage(db, id, image, now);
    return id;
  });
}

/** stockMoved: orders changed the stock while the form was open, so a saved stock is not the typed number. */
export function updateProduct(
  db: Db,
  id: number,
  input: ProductInput,
  now: string,
  image?: ImageInput | null,
): { stockMoved: boolean } {
  checkInput(input);
  return transaction(db, () => {
    db.prepare(
      `UPDATE products SET name = ?, kind = ?, description = ?, hidden = ?, updated_at = ? WHERE id = ?`,
    ).run(input.name, input.kind, input.description, input.hidden ? 1 : 0, now, id);
    const saved = saveVariants(db, id, input.variants);
    if (image) setProductImage(db, id, image, now);
    return saved;
  });
}

export function setHidden(db: Db, id: number, hidden: boolean, now: string): void {
  db.prepare("UPDATE products SET hidden = ?, updated_at = ? WHERE id = ?").run(hidden ? 1 : 0, now, id);
}

/** Make the product's variants match the input: update, add, and remove. */
function saveVariants(db: Db, productId: number, variants: VariantInput[]): { stockMoved: boolean } {
  const existing = db
    .prepare("SELECT id, size_grams, stock FROM variants WHERE product_id = ?")
    .all(productId) as { id: number; size_grams: number | null; stock: number }[];
  const keep = new Set<number>();
  let stockMoved = false;
  for (const v of variants) {
    const match = existing.find((e) => e.size_grams === v.sizeGrams);
    if (match) {
      // Example: the form showed 5, and the owner typed 15 because 10 packs arrived.
      // Meanwhile an order took 2, so the stock is 3 now. Save 3 + 10 = 13, not 15.
      const stock = v.stockShown == null ? v.stock : Math.max(0, match.stock + v.stock - v.stockShown);
      if (stock !== v.stock) stockMoved = true;
      db.prepare("UPDATE variants SET price_cents = ?, stock = ? WHERE id = ?").run(v.priceCents, stock, match.id);
      keep.add(match.id);
    } else {
      db.prepare("INSERT INTO variants (product_id, size_grams, price_cents, stock) VALUES (?, ?, ?, ?)").run(
        productId,
        v.sizeGrams,
        v.priceCents,
        v.stock,
      );
    }
  }
  // Old orders keep their own copy of name, size and price, so removing a variant is safe.
  for (const e of existing) {
    if (!keep.has(e.id)) db.prepare("DELETE FROM variants WHERE id = ?").run(e.id);
  }
  return { stockMoved };
}

function setProductImage(db: Db, productId: number, image: ImageInput, now: string): void {
  const old = db.prepare("SELECT image_id FROM products WHERE id = ?").get(productId) as
    | { image_id: number | null }
    | undefined;
  const imageId = Number(
    db
      .prepare("INSERT INTO images (content_type, data, created_at) VALUES (?, ?, ?)")
      .run(image.contentType, image.data, now).lastInsertRowid,
  );
  db.prepare("UPDATE products SET image_id = ? WHERE id = ?").run(imageId, productId);
  if (old?.image_id) db.prepare("DELETE FROM images WHERE id = ?").run(old.image_id);
}

function uniqueSlug(db: Db, base: string, exceptId: number | null): string {
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const row = db.prepare("SELECT id FROM products WHERE slug = ?").get(slug) as { id: number } | undefined;
    if (!row || row.id === exceptId) return slug;
  }
}

export function slugify(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return s || "product";
}
