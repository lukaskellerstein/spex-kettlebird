import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { createUser } from "../src/auth.ts";
import { openDb } from "../src/db.ts";
import { insertProduct } from "../src/products.ts";

async function withShop(fn: (base: string, cookie: string, id: number) => Promise<void>) {
  const db = openDb(":memory:");
  createUser(db, "owner@example.com", "a long enough password");
  const id = insertProduct(db, { slug: "sencha", kind: "green", name: "Sencha", photo: "sencha.svg", text: "t", priceHellers: 14900, stock: 5 });
  const server = createApp({ db, sessionSecret: "s" });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const login = await fetch(`${base}/admin/login`, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ email: "owner@example.com", password: "a long enough password" }),
    });
    await fn(base, login.headers.get("set-cookie")!.split(";")[0]!, id);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const act = (base: string, cookie: string, id: number, what: "hide" | "show") =>
  fetch(`${base}/admin/products/${id}/${what}`, { method: "POST", headers: { cookie }, redirect: "manual" });

test("hide and show need a sign-in", async () => {
  await withShop(async (base, _cookie, id) => {
    const res = await act(base, "", id, "hide");
    assert.equal(res.headers.get("location"), "/admin/login");
    assert.equal((await fetch(`${base}/products/sencha`)).status, 200);
  });
});

test("a hidden product leaves the store and its page answers 404, and showing it brings it back", async () => {
  await withShop(async (base, cookie, id) => {
    assert.match(await (await fetch(`${base}/`)).text(), /Sencha/);
    assert.equal((await act(base, cookie, id, "hide")).status, 303);
    assert.doesNotMatch(await (await fetch(`${base}/`)).text(), /Sencha/);
    assert.equal((await fetch(`${base}/products/sencha`)).status, 404);

    assert.equal((await act(base, cookie, id, "show")).status, 303);
    assert.match(await (await fetch(`${base}/`)).text(), /Sencha/);
    assert.equal((await fetch(`${base}/products/sencha`)).status, 200);
  });
});

test("a hidden product is still in the back-office list, marked as hidden, with a Show button", async () => {
  await withShop(async (base, cookie, id) => {
    let html = await (await fetch(`${base}/admin`, { headers: { cookie } })).text();
    assert.doesNotMatch(html, /\(hidden\)/);
    assert.match(html, new RegExp(`/admin/products/${id}/hide`));
    await act(base, cookie, id, "hide");
    html = await (await fetch(`${base}/admin`, { headers: { cookie } })).text();
    assert.match(html, /Sencha[^<]*<em class="hidden-mark">\(hidden\)/);
    assert.match(html, new RegExp(`/admin/products/${id}/show`));
  });
});

test("hiding an unknown product answers 404", async () => {
  await withShop(async (base, cookie) => {
    assert.equal((await act(base, cookie, 999, "hide")).status, 404);
  });
});
