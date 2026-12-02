import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { createUser } from "../src/auth.ts";
import { openDb } from "../src/db.ts";
import { getSizes, insertProduct } from "../src/products.ts";

async function withShop(fn: (base: string, cookie: string, db: ReturnType<typeof openDb>, id: number) => Promise<void>) {
  const db = openDb(":memory:");
  createUser(db, "owner@example.com", "a long enough password");
  const id = insertProduct(db, { slug: "sencha", kind: "green", name: "Sencha", photo: "s.svg", text: "Old.", priceHellers: 10000, stock: 25 });
  const server = createApp({ db, sessionSecret: "s" });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const login = await fetch(`${base}/admin/login`, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ email: "owner@example.com", password: "a long enough password" }),
    });
    await fn(base, login.headers.get("set-cookie")!.split(";")[0]!, db, id);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const good = {
  text: "New text.",
  price_50: "55", stock_50: "7",
  price_100: "99,90", stock_100: "8",
  price_250: "230", stock_250: "9",
};

const save = (base: string, cookie: string, id: number, body: Record<string, string>) =>
  fetch(`${base}/admin/products/${id}`, { method: "POST", headers: { cookie }, body: new URLSearchParams(body), redirect: "manual" });

test("A5: the edit form of a tea has a price and stock for each size", async () => {
  await withShop(async (base, cookie, _db, id) => {
    const html = await (await fetch(`${base}/admin/products/${id}/edit`, { headers: { cookie } })).text();
    assert.match(html, /name="price_50" value="50"/);
    assert.match(html, /name="price_100" value="100"/);
    assert.match(html, /name="stock_100" value="25"/);
    assert.match(html, /name="price_250" value="250"/);
    assert.match(html, /name="stock_250" value="0"/);
  });
});

test("A5: a signed-in person changes price and stock of each size, and the store shows it", async () => {
  await withShop(async (base, cookie, db, id) => {
    assert.equal((await save(base, "", id, good)).headers.get("location"), "/admin/login");
    const res = await save(base, cookie, id, good);
    assert.equal(res.status, 303);
    assert.deepEqual(
      getSizes(db, id).map((s) => [s.grams, s.priceHellers, s.stock]),
      [[50, 5500, 7], [100, 9990, 8], [250, 23000, 9]],
    );
    const page = await (await fetch(`${base}/products/sencha`)).text();
    assert.match(page, /99,90\s/);
    assert.match(page, /New text\./);
  });
});

test("A5: an invalid price or stock of any size is refused and nothing changes", async () => {
  await withShop(async (base, cookie, db, id) => {
    for (const bad of [
      { ...good, price_50: "abc" },
      { ...good, stock_250: "-1" },
      { ...good, stock_100: "1.5" },
      { ...good, price_250: "" },
      { ...good, text: "" },
    ]) {
      assert.equal((await save(base, cookie, id, bad)).status, 422, JSON.stringify(bad));
    }
    assert.deepEqual(
      getSizes(db, id).map((s) => [s.grams, s.priceHellers, s.stock]),
      [[50, 5000, 0], [100, 10000, 25], [250, 25000, 0]],
    );
  });
});
