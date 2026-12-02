import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "./db.ts";
import { moveTeasToSizes, type NewProduct } from "./products.ts";

/** Sample products. Prices are in hellers (1/100 CZK), VAT included. */
export const SAMPLE_PRODUCTS: NewProduct[] = [
  { slug: "sencha", kind: "green", name: "Sencha", photo: "sencha.svg", text: "A fresh, grassy green tea from Japan.", priceHellers: 14900, stock: 25 },
  { slug: "gunpowder", kind: "green", name: "Gunpowder", photo: "gunpowder.svg", text: "Rolled green tea with a smoky, bold taste.", priceHellers: 11900, stock: 0 },
  { slug: "assam", kind: "black", name: "Assam", photo: "assam.svg", text: "A strong, malty black tea for the morning.", priceHellers: 12900, stock: 40 },
  { slug: "earl-grey", kind: "black", name: "Earl Grey", photo: "earl-grey.svg", text: "Black tea with bergamot.", priceHellers: 13900, stock: 18 },
  { slug: "tie-guan-yin", kind: "oolong", name: "Tie Guan Yin", photo: "tie-guan-yin.svg", text: "A floral, creamy oolong.", priceHellers: 21900, stock: 12 },
  { slug: "chamomile", kind: "herbal", name: "Chamomile", photo: "chamomile.svg", text: "Soft and sweet, for the evening.", priceHellers: 9900, stock: 30 },
  { slug: "peppermint", kind: "herbal", name: "Peppermint", photo: "peppermint.svg", text: "Cool and clean. No caffeine.", priceHellers: 8900, stock: 22 },
  { slug: "cast-iron-teapot", kind: "teapot", name: "Cast iron teapot", photo: "cast-iron-teapot.svg", text: "A 0.8 litre teapot that keeps the tea hot.", priceHellers: 119000, stock: 5 },
  { slug: "ceramic-cup", kind: "cup", name: "Ceramic cup", photo: "ceramic-cup.svg", text: "A hand-glazed cup, 150 ml.", priceHellers: 29000, stock: 14 },
];

/** Load the sample products. Safe to run twice: a product that exists is left as it is. */
export function seedSampleData(db: DatabaseSync): void {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO products (slug, kind, name, photo, text, price_hellers, stock, hidden)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
  );
  for (const p of SAMPLE_PRODUCTS) {
    insert.run(p.slug, p.kind, p.name, p.photo, p.text, p.priceHellers, p.stock);
  }
  moveTeasToSizes(db);
}

if (import.meta.main) {
  const dbFile = process.env.KETTLEBIRD_DB ?? "data/kettlebird.db";
  mkdirSync(dirname(dbFile), { recursive: true });
  seedSampleData(openDb(dbFile));
  console.log(`Sample products are in ${dbFile}`);
}
