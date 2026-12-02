import type { DatabaseSync } from "node:sqlite";

/** Tea kinds first, then the things that are not tea. */
export const KINDS = ["green", "black", "oolong", "herbal", "teapot", "cup"] as const;
export type Kind = (typeof KINDS)[number];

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
  return Number(r.lastInsertRowid);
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

/** Change the text, price and stock of a product. Returns false when there is no such product. */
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

/** Hide or show a product in the store. Returns false when there is no such product. */
export function setHidden(db: DatabaseSync, id: number, hidden: boolean): boolean {
  const r = db.prepare("UPDATE products SET hidden = ? WHERE id = ?").run(hidden ? 1 : 0, id);
  return Number(r.changes) > 0;
}

export function getProductBySlug(db: DatabaseSync, slug: string): Product | undefined {
  const r = db.prepare("SELECT * FROM products WHERE slug = ?").get(slug) as Row | undefined;
  return r && fromRow(r);
}
