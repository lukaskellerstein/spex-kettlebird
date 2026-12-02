import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.ts";
import { KINDS, getProduct, insertProduct } from "../src/products.ts";
import { seedSampleData } from "../src/seed.ts";

test("a product keeps kind, name, photo, text, price in hellers and stock", () => {
  const db = openDb(":memory:");
  const id = insertProduct(db, {
    slug: "sencha",
    kind: "green",
    name: "Sencha",
    photo: "sencha.svg",
    text: "Fresh and grassy.",
    priceHellers: 12900,
    stock: 7,
  });
  const p = getProduct(db, id);
  assert.ok(p);
  assert.equal(p.kind, "green");
  assert.equal(p.name, "Sencha");
  assert.equal(p.photo, "sencha.svg");
  assert.equal(p.text, "Fresh and grassy.");
  assert.equal(p.priceHellers, 12900);
  assert.equal(p.stock, 7);
  assert.equal(p.hidden, false);
});

test("a kind outside the list is refused", () => {
  const db = openDb(":memory:");
  assert.throws(() =>
    insertProduct(db, {
      slug: "x",
      kind: "coffee" as never,
      name: "X",
      photo: "x.svg",
      text: "",
      priceHellers: 100,
      stock: 1,
    }),
  );
});

test("a negative stock or price is refused", () => {
  const db = openDb(":memory:");
  const base = { slug: "x", kind: "green" as const, name: "X", photo: "x.svg", text: "" };
  assert.throws(() => insertProduct(db, { ...base, priceHellers: 100, stock: -1 }));
  assert.throws(() => insertProduct(db, { ...base, priceHellers: -5, stock: 1 }));
});

test("sample data has a product of every kind", () => {
  const db = openDb(":memory:");
  seedSampleData(db);
  const kinds = db.prepare("SELECT DISTINCT kind FROM products").all() as { kind: string }[];
  assert.deepEqual(new Set(kinds.map((k) => k.kind)), new Set(KINDS));
});

test("sample data can run twice without duplicates", () => {
  const db = openDb(":memory:");
  seedSampleData(db);
  const first = (db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }).n;
  seedSampleData(db);
  const second = (db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }).n;
  assert.ok(first >= KINDS.length);
  assert.equal(second, first);
});
