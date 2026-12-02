import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { insertProduct } from "../src/products.ts";
import { formatCzk } from "../src/html.ts";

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

function client(url: string) {
  let cookie = "";
  async function post(path: string, data: Record<string, string | number>) {
    const r = await fetch(url + path, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) },
      body: new URLSearchParams(Object.entries(data).map(([k, v]) => [k, String(v)])).toString(),
    });
    const set = r.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!;
    await r.text();
    return r;
  }
  const basket = async () => (await fetch(`${url}/basket`, { headers: cookie ? { cookie } : {} })).text();
  return { post, basket };
}

const tea = { kind: "green" as const, photo: "x.svg", text: "t", priceHellers: 10000, stock: 10 };

function setup(db: ReturnType<typeof openDb>) {
  const id = insertProduct(db, { ...tea, slug: "sencha", name: "Sencha" });
  db.prepare("UPDATE product_sizes SET stock = 4 WHERE product_id = ? AND grams = 250").run(id);
  return id;
}

test("A3: the product page of a tea shows each size with price and stock", async () => {
  await withShop(async (url, db) => {
    setup(db);
    const html = await (await fetch(`${url}/products/sencha`)).text();
    assert.ok(html.includes("50 g") && html.includes(formatCzk(5000)));
    assert.ok(html.includes("100 g") && html.includes(formatCzk(10000)));
    assert.ok(html.includes("250 g") && html.includes(formatCzk(25000)));
    assert.equal((html.match(/name="size"/g) ?? []).length, 3);
  });
});

test("A3: a sold-out size is disabled and cannot be added", async () => {
  await withShop(async (url, db) => {
    const id = setup(db);
    const html = await (await fetch(`${url}/products/sencha`)).text();
    assert.match(html, /value="50" disabled/); // 50 g has stock 0
    assert.doesNotMatch(html, /value="100" disabled/);
    const c = client(url);
    const r = await c.post("/basket/add", { product: id, size: 50, quantity: 1 });
    assert.equal(r.status, 409);
    assert.ok((await c.basket()).includes("empty"));
  });
});

test("A3: a teapot page has no size choice", async () => {
  await withShop(async (url, db) => {
    insertProduct(db, { ...tea, kind: "teapot", slug: "pot", name: "Pot" });
    const html = await (await fetch(`${url}/products/pot`)).text();
    assert.ok(!html.includes('name="size"'));
    assert.ok(html.includes("Add to basket"));
  });
});

test("A4: a basket line holds its size, price and stock of that size", async () => {
  await withShop(async (url, db) => {
    const id = setup(db);
    const c = client(url);
    await c.post("/basket/add", { product: id, size: 250, quantity: 2 });
    await c.post("/basket/add", { product: id, size: 100, quantity: 1 });
    const html = await c.basket();
    assert.ok(html.includes("250 g") && html.includes("100 g"));
    assert.ok(html.includes(formatCzk(2 * 25000 + 10000)));
    // the cap is the stock of the size (4 for 250 g)
    await c.post("/basket/update", { product: id, size: 250, quantity: 99 });
    assert.ok((await c.basket()).includes('value="4"'));
    await c.post("/basket/remove", { product: id, size: 250 });
    const after = await c.basket();
    assert.ok(!after.includes("250 g") && after.includes("100 g"));
  });
});
