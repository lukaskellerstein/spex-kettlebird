import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { insertProduct } from "../src/products.ts";
import { formatCzk } from "../src/html.ts";
import { config } from "../src/config.ts";
import { orderTotals } from "../src/checkout.ts";

test("the shipping fee in the config is 99 CZK and the country is Czechia", () => {
  assert.equal(config.shippingFeeHellers, 9900);
  assert.equal(config.country, "Czechia");
});

test("the total is the sum of the lines plus the flat shipping fee", () => {
  const t = orderTotals([
    { priceHellers: 10000, quantity: 2 },
    { priceHellers: 25050, quantity: 1 },
  ]);
  assert.equal(t.itemsHellers, 45050);
  assert.equal(t.shippingHellers, 9900);
  assert.equal(t.totalHellers, 54950);
});

test("checkout shows items, shipping and the total before payment", async () => {
  const db = openDb(":memory:");
  const server = createApp({ db });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const id = insertProduct(db, {
      kind: "green",
      photo: "x.svg",
      text: "t",
      priceHellers: 10000,
      slug: "a",
      name: "Tea A",
      stock: 10,
    });
    const add = await fetch(`${url}/basket/add`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `product=${id}&quantity=2`,
    });
    const cookie = add.headers.get("set-cookie")!.split(";")[0]!;
    const html = await (await fetch(`${url}/checkout`, { headers: { cookie } })).text();
    assert.ok(html.includes(formatCzk(20000))); // items
    assert.ok(html.includes(formatCzk(9900))); // shipping
    assert.ok(html.includes(formatCzk(29900))); // total
    assert.ok(html.includes("Prices include VAT"));
    // an empty basket has nothing to check out
    const empty = await fetch(`${url}/checkout`, { redirect: "manual" });
    assert.equal(empty.status, 303);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
