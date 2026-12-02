import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/db.ts";
import { getProductBySlug, getSizes } from "../src/products.ts";
import { SAMPLE_PRODUCTS, seedSampleData } from "../src/seed.ts";

test("A1: each tea has 50, 100 and 250 g; teapots and cups have none", () => {
  const db = openDb(":memory:");
  seedSampleData(db);
  for (const sp of SAMPLE_PRODUCTS) {
    const sizes = getSizes(db, getProductBySlug(db, sp.slug)!.id);
    if (sp.kind === "teapot" || sp.kind === "cup") assert.equal(sizes.length, 0, sp.slug);
    else assert.deepEqual(sizes.map((s) => s.grams), [50, 100, 250], sp.slug);
  }
});

test("A1: each size keeps its own price and stock", () => {
  const db = openDb(":memory:");
  seedSampleData(db);
  db.prepare("UPDATE product_sizes SET price_hellers = 1, stock = 3 WHERE grams = 250").run();
  const s = getSizes(db, getProductBySlug(db, "assam")!.id);
  assert.equal(s[2].priceHellers, 1);
  assert.equal(s[2].stock, 3);
  assert.equal(s[1].priceHellers, 12900);
});

test("A2: the move on an old database keeps old price and stock as the 100 g size", () => {
  const file = join(mkdtempSync(join(tmpdir(), "kb-")), "old.db");
  const old = openDb(file);
  old.exec(
    "INSERT INTO products (slug, kind, name, photo, text, price_hellers, stock) VALUES " +
      "('sencha','green','Sencha','s.svg','t',14900,25), ('pot','teapot','Pot','p.svg','t',119000,5)",
  );
  old.exec("DROP TABLE product_sizes");
  old.close();

  const db = openDb(file); // the move runs here
  const p = getProductBySlug(db, "sencha")!;
  assert.deepEqual(
    getSizes(db, p.id).map((s) => [s.grams, s.priceHellers, s.stock]),
    [
      [50, 7450, 0],
      [100, 14900, 25],
      [250, 37250, 0],
    ],
  );
  assert.equal(getSizes(db, getProductBySlug(db, "pot")!.id).length, 0);
  assert.equal(p.priceHellers, 14900);
  assert.equal(p.stock, 25);

  openDb(file).close(); // a second run changes nothing
  assert.equal(getSizes(db, p.id).length, 3);
});
