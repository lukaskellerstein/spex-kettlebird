import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { seedSampleData } from "../src/seed.ts";

async function withSeededShop(fn: (base: string) => Promise<void>) {
  const db = openDb(":memory:");
  seedSampleData(db);
  const server = createApp({ db });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("the catalog groups teas green, black, oolong, herbal, then teapots and cups", async () => {
  await withSeededShop(async (base) => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    const headings = [...html.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]);
    assert.deepEqual(headings, ["Green tea", "Black tea", "Oolong tea", "Herbal tea", "Teapots", "Cups"]);
  });
});

test("each entry shows name, photo and price, and links to its product page", async () => {
  await withSeededShop(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /<a href="\/products\/sencha">/);
    assert.match(html, /<img[^>]+src="\/photos\/sencha\.svg"/);
    assert.ok(html.includes("Sencha"));
    assert.ok(html.includes("149 Kč"));
  });
});

test("a product sits in the group of its kind", async () => {
  await withSeededShop(async (base) => {
    const html = await (await fetch(`${base}/`)).text();
    const at = (s: string) => html.indexOf(s);
    assert.ok(at("Green tea") < at("/products/sencha"));
    assert.ok(at("/products/sencha") < at("Black tea"));
    assert.ok(at("Black tea") < at("/products/assam"));
    assert.ok(at("/products/assam") < at("Oolong tea"));
    assert.ok(at("Teapots") < at("/products/cast-iron-teapot"));
    assert.ok(at("Cups") < at("/products/ceramic-cup"));
  });
});

test("an empty group is left out", async () => {
  const db = openDb(":memory:");
  const server = createApp({ db });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.ok(!html.includes("<h2"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
