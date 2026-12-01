import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SEED } from "./catalog.ts";
import type { Product } from "./catalog.ts";
import { openDataFile } from "./datafile.ts";

const withoutId = ({ id: _id, ...rest }: Product): Omit<Product, "id"> => rest;

test("openDataFile on a path in a missing folder makes the folder and a file with the 10 SEED products", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "datafile-")), "data");
  const file = join(dir, "kettlebird.db");
  assert.equal(existsSync(dir), false);

  const data = openDataFile(file);
  try {
    assert.equal(existsSync(dir), true);
    assert.equal(existsSync(file), true);
    const products = data.listProducts();
    assert.equal(products.length, 10);
    assert.deepEqual(products.map(withoutId), [...SEED]);
    assert.equal(data.db.prepare("PRAGMA user_version").get()?.user_version, 1);
  } finally {
    data.close();
  }
});

test("a second open of an existing file keeps the stored rows and does not seed again", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "datafile-")), "data");
  const file = join(dir, "kettlebird.db");

  const first = openDataFile(file);
  first.db.prepare("UPDATE products SET stock = ? WHERE name = ?").run(3, "Sencha");
  first.close();

  const again = openDataFile(file);
  try {
    const products = again.listProducts();
    assert.equal(products.length, 10);
    assert.equal(products.find((p) => p.name === "Sencha")?.stock, 3);
  } finally {
    again.close();
  }
});

test("after close() the folder holds only the data file", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "datafile-")), "data");
  const file = join(dir, "kettlebird.db");

  const data = openDataFile(file);
  data.db.prepare("UPDATE products SET stock = ? WHERE name = ?").run(7, "Assam");
  data.listProducts();
  data.close();

  assert.deepEqual(readdirSync(dir), ["kettlebird.db"]);
});
