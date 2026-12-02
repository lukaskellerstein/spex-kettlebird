import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { createUser } from "../src/auth.ts";
import { openDb } from "../src/db.ts";
import { parsePriceHellers, slugify } from "../src/admin-products.ts";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

async function withShop(fn: (base: string, cookie: string, db: ReturnType<typeof openDb>, uploads: string) => Promise<void>) {
  const db = openDb(":memory:");
  const uploads = mkdtempSync(join(tmpdir(), "kb-uploads-"));
  createUser(db, "owner@example.com", "a long enough password");
  const server = createApp({ db, sessionSecret: "s", uploadDir: uploads });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const login = await fetch(`${base}/admin/login`, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ email: "owner@example.com", password: "a long enough password" }),
    });
    await fn(base, login.headers.get("set-cookie")!.split(";")[0]!, db, uploads);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(uploads, { recursive: true, force: true });
  }
}

function productBody(over: Record<string, string> = {}, photo: Buffer | null = PNG, filename = "tea.png") {
  const f = new FormData();
  const fields = { name: "Jasmine Pearls", kind: "green", text: "Scented with jasmine.", price: "189,50", stock: "12", ...over };
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  if (photo) f.set("photo", new Blob([new Uint8Array(photo)]), filename);
  return f;
}

const send = (base: string, cookie: string, body: FormData) =>
  fetch(`${base}/admin/products`, { method: "POST", headers: { cookie }, body, redirect: "manual" });

test("the add form needs a sign-in and asks for name, kind, text, price, stock and photo", async () => {
  await withShop(async (base, cookie) => {
    const anon = await fetch(`${base}/admin/products/new`, { redirect: "manual" });
    assert.equal(anon.headers.get("location"), "/admin/login");
    const anonPost = await fetch(`${base}/admin/products`, { method: "POST", body: productBody(), redirect: "manual" });
    assert.equal(anonPost.headers.get("location"), "/admin/login");
    const html = await (await fetch(`${base}/admin/products/new`, { headers: { cookie } })).text();
    for (const n of ["name", "kind", "text", "price", "stock", "photo"]) assert.match(html, new RegExp(`name="${n}"`));
    assert.match(html, /enctype="multipart\/form-data"/);
  });
});

test("a new product shows in the store with its price, stock and uploaded photo", async () => {
  await withShop(async (base, cookie, db, uploads) => {
    const res = await send(base, cookie, productBody());
    assert.equal(res.status, 303);
    const row = db.prepare("SELECT * FROM products WHERE name = 'Jasmine Pearls'").get() as Record<string, unknown>;
    assert.equal(row.slug, "jasmine-pearls");
    assert.equal(row.price_hellers, 18950);
    assert.equal(row.stock, 12);
    assert.equal(row.hidden, 0);
    assert.equal(readdirSync(uploads).length, 1);

    const shop = await (await fetch(`${base}/`)).text();
    assert.match(shop, /Jasmine Pearls/);
    assert.match(shop, /189,50\s/);
    const page = await fetch(`${base}/products/jasmine-pearls`);
    assert.equal(page.status, 200);
    const photo = await fetch(`${base}/photos/${row.photo}`);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await photo.arrayBuffer()), PNG);
  });
});

test("a photo of the wrong type is refused, whatever its file name says", async () => {
  await withShop(async (base, cookie, db, uploads) => {
    const res = await send(base, cookie, productBody({}, Buffer.from("<svg onload=alert(1)></svg>"), "tea.png"));
    assert.equal(res.status, 422);
    assert.match(await res.text(), /must be a PNG, JPEG or WebP/);
    assert.equal((db.prepare("SELECT count(*) AS n FROM products").get() as { n: number }).n, 0);
    assert.equal(readdirSync(uploads).length, 0);
  });
});

test("a photo that is too big is refused", async () => {
  await withShop(async (base, cookie, db) => {
    const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024 + 10)]);
    const res = await send(base, cookie, productBody({}, big));
    assert.equal(res.status, 422);
    assert.match(await res.text(), /too big/);
    assert.equal((db.prepare("SELECT count(*) AS n FROM products").get() as { n: number }).n, 0);
  });
});

test("a missing photo and bad fields are refused, and the typed values stay in the form", async () => {
  await withShop(async (base, cookie, db) => {
    const res = await send(base, cookie, productBody({ name: "", price: "abc", stock: "-1", kind: "soup" }, null));
    assert.equal(res.status, 422);
    const html = await res.text();
    for (const m of [/Enter a name/, /Enter a price/, /whole number/, /Choose a kind/, /Choose a photo/]) assert.match(html, m);
    assert.equal((db.prepare("SELECT count(*) AS n FROM products").get() as { n: number }).n, 0);
    const kept = await send(base, cookie, productBody({ text: "<b>x</b>", price: "oops" }));
    assert.match(await kept.text(), /&lt;b&gt;x&lt;\/b&gt;/);
  });
});

test("two products with the same name get different pages", async () => {
  await withShop(async (base, cookie, db) => {
    await send(base, cookie, productBody());
    await send(base, cookie, productBody());
    const slugs = (db.prepare("SELECT slug FROM products ORDER BY id").all() as { slug: string }[]).map((r) => r.slug);
    assert.deepEqual(slugs, ["jasmine-pearls", "jasmine-pearls-2"]);
  });
});

test("price and slug helpers", () => {
  assert.equal(parsePriceHellers("149"), 14900);
  assert.equal(parsePriceHellers("129.5"), 12950);
  assert.ok(Number.isNaN(parsePriceHellers("-3")));
  assert.equal(slugify("Čaj Zelený #1"), "caj-zeleny-1");
});
