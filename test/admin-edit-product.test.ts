import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { createUser } from "../src/auth.ts";
import { openDb } from "../src/db.ts";
import { priceFieldText } from "../src/admin-products.ts";
import { getProduct, insertProduct } from "../src/products.ts";

async function withShop(fn: (base: string, cookie: string, db: ReturnType<typeof openDb>, id: number) => Promise<void>) {
  const db = openDb(":memory:");
  createUser(db, "owner@example.com", "a long enough password");
  const id = insertProduct(db, {
    slug: "sencha",
    kind: "teapot",
    name: "Sencha",
    photo: "sencha.svg",
    text: "Old text.",
    priceHellers: 14900,
    stock: 25,
  });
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

const save = (base: string, cookie: string, id: number, body: Record<string, string>) =>
  fetch(`${base}/admin/products/${id}`, {
    method: "POST",
    headers: { cookie },
    body: new URLSearchParams(body),
    redirect: "manual",
  });

test("the edit form needs a sign-in and shows the current text, price and stock", async () => {
  await withShop(async (base, cookie, _db, id) => {
    assert.equal((await fetch(`${base}/admin/products/${id}/edit`, { redirect: "manual" })).headers.get("location"), "/admin/login");
    assert.equal((await save(base, "", id, { text: "x", price: "1", stock: "1" })).headers.get("location"), "/admin/login");
    const html = await (await fetch(`${base}/admin/products/${id}/edit`, { headers: { cookie } })).text();
    assert.match(html, /Old text\./);
    assert.match(html, /name="price" value="149"/);
    assert.match(html, /name="stock" value="25"/);
  });
});

test("a change of text, price and stock shows in the store at once", async () => {
  await withShop(async (base, cookie, db, id) => {
    const res = await save(base, cookie, id, { text: "New & better text.", price: "159,90", stock: "3" });
    assert.equal(res.status, 303);
    assert.deepEqual(
      { text: getProduct(db, id)!.text, price: getProduct(db, id)!.priceHellers, stock: getProduct(db, id)!.stock },
      { text: "New & better text.", price: 15990, stock: 3 },
    );
    const page = await (await fetch(`${base}/products/sencha`)).text();
    assert.match(page, /New &amp; better text\./);
    assert.match(page, /159,90\s/);
    const list = await (await fetch(`${base}/`)).text();
    assert.match(list, /159,90\s/);
  });
});

test("an invalid price or a negative stock is refused and nothing changes", async () => {
  await withShop(async (base, cookie, db, id) => {
    for (const bad of [
      { text: "t", price: "abc", stock: "3" },
      { text: "t", price: "-5", stock: "3" },
      { text: "t", price: "10", stock: "-1" },
      { text: "t", price: "10", stock: "1.5" },
      { text: "", price: "10", stock: "1" },
    ]) {
      const res = await save(base, cookie, id, bad);
      assert.equal(res.status, 422, JSON.stringify(bad));
    }
    const p = getProduct(db, id)!;
    assert.deepEqual([p.text, p.priceHellers, p.stock], ["Old text.", 14900, 25]);
  });
});

test("an unknown product answers 404", async () => {
  await withShop(async (base, cookie) => {
    assert.equal((await fetch(`${base}/admin/products/999/edit`, { headers: { cookie } })).status, 404);
    assert.equal((await save(base, cookie, 999, { text: "t", price: "1", stock: "1" })).status, 404);
  });
});

test("the back-office list shows every product with an edit link", async () => {
  await withShop(async (base, cookie, _db, id) => {
    const html = await (await fetch(`${base}/admin`, { headers: { cookie } })).text();
    assert.match(html, /Sencha/);
    assert.match(html, new RegExp(`/admin/products/${id}/edit`));
  });
});

test("price field text", () => {
  assert.equal(priceFieldText(14900), "149");
  assert.equal(priceFieldText(12905), "129,05");
});
