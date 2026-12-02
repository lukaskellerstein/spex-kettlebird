import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { insertProduct } from "../src/products.ts";

async function withShop(fn: (base: string, db: ReturnType<typeof openDb>) => Promise<void>) {
  const db = openDb(":memory:");
  const server = createApp({ db });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`, db);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const base = { kind: "green" as const, photo: "x.svg", text: "t", priceHellers: 10000 };

test("stock above 0 shows in stock, on the list and on the product page", async () => {
  await withShop(async (url, db) => {
    // A teapot: a tea page lists its sizes, and the sold-out ones say so (see size-basket.test.ts).
    insertProduct(db, { ...base, kind: "teapot", slug: "a", name: "A", stock: 5 });
    const list = await (await fetch(`${url}/`)).text();
    const page = await (await fetch(`${url}/products/a`)).text();
    for (const html of [list, page]) {
      assert.ok(html.includes("In stock"));
      assert.ok(!html.includes("Sold out"));
    }
  });
});

test("stock 0 shows sold out, on the list and on the product page", async () => {
  await withShop(async (url, db) => {
    insertProduct(db, { ...base, slug: "b", name: "B", stock: 0 });
    const list = await (await fetch(`${url}/`)).text();
    const page = await (await fetch(`${url}/products/b`)).text();
    for (const html of [list, page]) {
      assert.ok(html.includes("Sold out"));
      assert.ok(!html.includes("In stock"));
    }
  });
});

test("a hidden product is on no list and its page answers 404", async () => {
  await withShop(async (url, db) => {
    insertProduct(db, { ...base, slug: "c", name: "Secret tea", stock: 5, hidden: true });
    insertProduct(db, { ...base, slug: "d", name: "Open tea", stock: 5 });
    const list = await (await fetch(`${url}/`)).text();
    assert.ok(!list.includes("Secret tea"));
    assert.ok(!list.includes("/products/c"));
    assert.ok(list.includes("Open tea"));
    assert.equal((await fetch(`${url}/products/c`)).status, 404);
    assert.equal((await fetch(`${url}/products/d`)).status, 200);
  });
});
