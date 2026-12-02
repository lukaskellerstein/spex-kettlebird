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

const base = { kind: "green" as const, photo: "x.svg", text: "t", priceHellers: 10000 };

/** A tiny browser: keeps the cookie, does not follow redirects. */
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
  async function basket() {
    const r = await fetch(`${url}/basket`, { headers: cookie ? { cookie } : {} });
    return r.text();
  }
  return { post, basket };
}

test("add, change quantity and remove work without an account and survive reloads", async () => {
  await withShop(async (url, db) => {
    const id = insertProduct(db, { ...base, slug: "a", name: "Tea A", stock: 10 });
    const c = client(url);
    const r = await c.post("/basket/add", { product: id, quantity: 2 });
    assert.equal(r.status, 303);
    const first = await c.basket();
    assert.ok(first.includes("Tea A"));
    assert.ok(first.includes('value="2"'));
    assert.equal(await c.basket(), first); // a reload shows the same basket
    await c.post("/basket/update", { product: id, quantity: 5 });
    const changed = await c.basket();
    assert.ok(changed.includes('value="5"'));
    assert.ok(changed.includes(formatCzk(50000))); // 5 x 100 Kč
    await c.post("/basket/remove", { product: id });
    assert.ok((await c.basket()).includes("empty"));
  });
});

test("the basket page shows lines and a sum", async () => {
  await withShop(async (url, db) => {
    const a = insertProduct(db, { ...base, slug: "a", name: "Tea A", stock: 10 });
    const b = insertProduct(db, { ...base, slug: "b", name: "Tea B", priceHellers: 25050, stock: 10 });
    const c = client(url);
    await c.post("/basket/add", { product: a, quantity: 2 });
    await c.post("/basket/add", { product: b, quantity: 1 });
    const html = await c.basket();
    assert.ok(html.includes("Tea A") && html.includes("Tea B"));
    assert.ok(html.includes(`Sum: ${formatCzk(45050)}`));
    assert.ok(html.includes("450,50"));
  });
});

test("baskets of two visitors are separate", async () => {
  await withShop(async (url, db) => {
    const id = insertProduct(db, { ...base, slug: "a", name: "Tea A", stock: 10 });
    const c1 = client(url);
    const c2 = client(url);
    await c1.post("/basket/add", { product: id });
    assert.ok((await c2.basket()).includes("empty"));
  });
});

test("the quantity cannot go above the stock", async () => {
  await withShop(async (url, db) => {
    const id = insertProduct(db, { ...base, slug: "a", name: "Tea A", stock: 3 });
    const c = client(url);
    await c.post("/basket/add", { product: id, quantity: 2 });
    await c.post("/basket/add", { product: id, quantity: 2 });
    assert.ok((await c.basket()).includes('value="3"'));
    await c.post("/basket/update", { product: id, quantity: 99 });
    assert.ok((await c.basket()).includes('value="3"'));
    await c.post("/basket/add", { product: id, quantity: 1000 });
    assert.ok((await c.basket()).includes('value="3"'));
  });
});

test("a sold-out product cannot be added, and has no add button", async () => {
  await withShop(async (url, db) => {
    const id = insertProduct(db, { ...base, slug: "s", name: "Gone", stock: 0 });
    const c = client(url);
    const r = await c.post("/basket/add", { product: id });
    assert.equal(r.status, 409);
    assert.ok((await c.basket()).includes("empty"));
    assert.ok(!(await (await fetch(`${url}/products/s`)).text()).includes("Add to basket"));
  });
});

test("a hidden or unknown product cannot be added", async () => {
  await withShop(async (url, db) => {
    const id = insertProduct(db, { ...base, slug: "h", name: "Secret", stock: 5, hidden: true });
    const c = client(url);
    assert.equal((await c.post("/basket/add", { product: id })).status, 404);
    assert.equal((await c.post("/basket/add", { product: 9999 })).status, 404);
    assert.equal((await c.post("/basket/add", { product: "x" })).status, 404);
  });
});

test("the product page of an in-stock product has an add button", async () => {
  await withShop(async (url, db) => {
    insertProduct(db, { ...base, slug: "a", name: "Tea A", stock: 4 });
    assert.ok((await (await fetch(`${url}/products/a`)).text()).includes("Add to basket"));
  });
});
