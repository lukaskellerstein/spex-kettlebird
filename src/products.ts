import type { DatabaseSync } from "node:sqlite";

/** Tea kinds first, then the things that are not tea. */
export const KINDS = ["green", "black", "oolong", "herbal", "teapot", "cup"] as const;
export type Kind = (typeof KINDS)[number];

/** The sizes of a tea, in grams. Teapots and cups have none. */
export const SIZES = [50, 100, 250] as const;
export type Size = (typeof SIZES)[number];

export const hasSizes = (kind: Kind): boolean => kind !== "teapot" && kind !== "cup";

export type ProductSize = {
  productId: number;
  grams: Size;
  /** Price in hellers (1/100 CZK), VAT included. */
  priceHellers: number;
  stock: number;
};

export type Product = {
  id: number;
  slug: string;
  kind: Kind;
  name: string;
  photo: string;
  text: string;
  /** Price in hellers (1/100 CZK), VAT included. */
  priceHellers: number;
  stock: number;
  hidden: boolean;
};

export type NewProduct = Omit<Product, "id" | "hidden"> & { hidden?: boolean };

type Row = {
  id: number;
  slug: string;
  kind: Kind;
  name: string;
  photo: string;
  text: string;
  price_hellers: number;
  stock: number;
  hidden: number;
};

function fromRow(r: Row): Product {
  return {
    id: r.id,
    slug: r.slug,
    kind: r.kind,
    name: r.name,
    photo: r.photo,
    text: r.text,
    priceHellers: r.price_hellers,
    stock: r.stock,
    hidden: r.hidden === 1,
  };
}

export function insertProduct(db: DatabaseSync, p: NewProduct): number {
  const r = db
    .prepare(
      `INSERT INTO products (slug, kind, name, photo, text, price_hellers, stock, hidden)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(p.slug, p.kind, p.name, p.photo, p.text, p.priceHellers, p.stock, p.hidden ? 1 : 0);
  const id = Number(r.lastInsertRowid);
  if (hasSizes(p.kind)) addDefaultSizes(db, id, p.priceHellers, p.stock);
  return id;
}

/**
 * Give a tea its three sizes. 100 g gets the price and stock given; 50 g and 250 g get the
 * same price per gram and stock 0. A size that exists is left as it is.
 */
export function addDefaultSizes(db: DatabaseSync, productId: number, price100: number, stock100: number): void {
  const insert = db.prepare(
    "INSERT OR IGNORE INTO product_sizes (product_id, grams, price_hellers, stock) VALUES (?, ?, ?, ?)",
  );
  for (const grams of SIZES) {
    insert.run(productId, grams, Math.round((price100 * grams) / 100), grams === 100 ? stock100 : 0);
  }
}

/** The data move: every tea without sizes gets them from its old price and stock. */
export function moveTeasToSizes(db: DatabaseSync): void {
  const rows = db
    .prepare(
      `SELECT id, price_hellers, stock FROM products
       WHERE kind NOT IN ('teapot', 'cup')
         AND NOT EXISTS (SELECT 1 FROM product_sizes s WHERE s.product_id = products.id)`,
    )
    .all() as { id: number; price_hellers: number; stock: number }[];
  for (const r of rows) addDefaultSizes(db, r.id, r.price_hellers, r.stock);
}

/** The sizes of a product, smallest first. Empty for teapots and cups. */
export function getSizes(db: DatabaseSync, productId: number): ProductSize[] {
  const rows = db
    .prepare("SELECT * FROM product_sizes WHERE product_id = ? ORDER BY grams")
    .all(productId) as { product_id: number; grams: Size; price_hellers: number; stock: number }[];
  return rows.map((r) => ({ productId: r.product_id, grams: r.grams, priceHellers: r.price_hellers, stock: r.stock }));
}

export function getProduct(db: DatabaseSync, id: number): Product | undefined {
  const r = db.prepare("SELECT * FROM products WHERE id = ?").get(id) as Row | undefined;
  return r && fromRow(r);
}

/** The heading of each group in the catalog. */
export const KIND_LABELS: Record<Kind, string> = {
  green: "Green tea",
  black: "Black tea",
  oolong: "Oolong tea",
  herbal: "Herbal tea",
  teapot: "Teapots",
  cup: "Cups",
};

/** Visible products, grouped by kind in the order of KINDS. Empty groups are left out. */
export function listVisibleByKind(db: DatabaseSync): { kind: Kind; products: Product[] }[] {
  const rows = db
    .prepare("SELECT * FROM products WHERE hidden = 0 ORDER BY name COLLATE NOCASE")
    .all() as Row[];
  const all = rows.map(fromRow);
  return KINDS.map((kind) => ({ kind, products: all.filter((p) => p.kind === kind) })).filter(
    (g) => g.products.length > 0,
  );
}

/** Every product, hidden ones too, for the back office. */
export function listAll(db: DatabaseSync): Product[] {
  const rows = db.prepare("SELECT * FROM products ORDER BY name COLLATE NOCASE").all() as Row[];
  return rows.map(fromRow);
}

/** Change the text, price and stock of a teapot or cup. Returns false when there is no such product. */
export function updateProduct(
  db: DatabaseSync,
  id: number,
  change: { text: string; priceHellers: number; stock: number },
): boolean {
  const r = db
    .prepare("UPDATE products SET text = ?, price_hellers = ?, stock = ? WHERE id = ?")
    .run(change.text, change.priceHellers, change.stock, id);
  return Number(r.changes) > 0;
}

/** Change the text of a tea and the price and stock of each of its sizes, all or nothing. */
export function updateTea(
  db: DatabaseSync,
  id: number,
  change: { text: string; sizes: { grams: Size; priceHellers: number; stock: number }[] },
): boolean {
  db.exec("BEGIN");
  try {
    const r = db.prepare("UPDATE products SET text = ? WHERE id = ?").run(change.text, id);
    const set = db.prepare("UPDATE product_sizes SET price_hellers = ?, stock = ? WHERE product_id = ? AND grams = ?");
    for (const s of change.sizes) set.run(s.priceHellers, s.stock, id, s.grams);
    db.exec("COMMIT");
    return Number(r.changes) > 0;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Hide or show a product in the store. Returns false when there is no such product. */
export function setHidden(db: DatabaseSync, id: number, hidden: boolean): boolean {
  const r = db.prepare("UPDATE products SET hidden = ? WHERE id = ?").run(hidden ? 1 : 0, id);
  return Number(r.changes) > 0;
}

export function getProductBySlug(db: DatabaseSync, slug: string): Product | undefined {
  const r = db.prepare("SELECT * FROM products WHERE slug = ?").get(slug) as Row | undefined;
  return r && fromRow(r);
}
