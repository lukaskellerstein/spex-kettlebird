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

const sencha = {
  slug: "sencha",
  kind: "green" as const,
  name: "Sencha <b>",
  photo: "sencha.svg",
  text: "Fresh & grassy.",
  priceHellers: 14900,
  stock: 3,
};

test("prices are shown in CZK", () => {
  assert.equal(formatCzk(14900), "149 Kč");
  assert.equal(formatCzk(12950), "129,50 Kč");
  assert.equal(formatCzk(119000), "1 190 Kč");
});

test("the product page shows photo, text and price in CZK", async () => {
  await withShop(async (base, db) => {
    insertProduct(db, sencha);
    const res = await fetch(`${base}/products/sencha`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    const html = await res.text();
    assert.match(html, /<img[^>]+src="\/photos\/sencha\.svg"/);
    assert.ok(html.includes("Fresh &amp; grassy."));
    assert.ok(html.includes("149 Kč"));
  });
});

test("text of a product is escaped in the page", async () => {
  await withShop(async (base, db) => {
    insertProduct(db, sencha);
    const html = await (await fetch(`${base}/products/sencha`)).text();
    assert.ok(html.includes("Sencha &lt;b&gt;"));
    assert.ok(!html.includes("Sencha <b>"));
  });
});

test("an unknown product answers 404", async () => {
  await withShop(async (base) => {
    assert.equal((await fetch(`${base}/products/nope`)).status, 404);
  });
});

test("a photo is served from the public folder, and a path outside it is refused", async () => {
  await withShop(async (base) => {
    const ok = await fetch(`${base}/photos/sencha.svg`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("content-type") ?? "", /image\/svg\+xml/);
    const bad = await fetch(`${base}/photos/..%2F..%2Fpackage.json`);
    assert.equal(bad.status, 404);
  });
});
