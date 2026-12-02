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

export function getProductBySlug(db: DatabaseSync, slug: string): Product | undefined {
  const r = db.prepare("SELECT * FROM products WHERE slug = ?").get(slug) as Row | undefined;
  return r && fromRow(r);
}
