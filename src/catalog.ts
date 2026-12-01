import type { Db } from "./db.ts";

export type KindId = "green" | "black" | "oolong" | "herbal" | "teaware";
export type Kind = { id: KindId; name: string };

/** The order here is the order on the store page. */
export const KINDS: readonly Kind[] = [
  { id: "green", name: "Green tea" },
  { id: "black", name: "Black tea" },
  { id: "oolong", name: "Oolong" },
  { id: "herbal", name: "Herbal" },
  { id: "teaware", name: "Teapots & cups" },
];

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
