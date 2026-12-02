import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { insertProduct } from "../src/products.ts";
import { createFakePayments } from "../src/payment.ts";

const form = {
  name: "Jana Nováková",
  street: "Dlouhá 12",
  city: "Praha",
  postcode: "110 00",
  country: "Czechia",
  email: "jana@example.com",
};

test("after a paid checkout the done page shows the order number and thanks; unknown or bad ids give 404", async () => {
  const db = openDb(":memory:");
  const id = insertProduct(db, {
    kind: "green",
    photo: "x.svg",
    text: "t",
    priceHellers: 10000,
    slug: "a",
    name: "Tea A",
    stock: 5,
  });
  const server = createApp({ db, payments: createFakePayments() });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    // an order that does not exist (for example after a failed payment) has no page
    assert.equal((await fetch(`${url}/order/1/done`)).status, 404);
    assert.equal((await fetch(`${url}/order/abc/done`)).status, 404);

    const add = await fetch(`${url}/basket/add`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `product=${id}&quantity=1`,
    });
    const cookie = add.headers.get("set-cookie")!.split(";")[0]!;

    // failed payment: no order, so no done page
    const failed = await fetch(`${url}/checkout`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie },
      body: new URLSearchParams({ ...form, payment_token: "fail" }).toString(),
    });
    assert.equal(failed.status, 402);
    assert.equal((await fetch(`${url}/order/1/done`)).status, 404);

    // good payment: follow the redirect like a browser
    const ok = await fetch(`${url}/checkout`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie },
      body: new URLSearchParams(form).toString(),
    });
    assert.equal(ok.status, 200);
    assert.match(new URL(ok.url).pathname, /^\/order\/1\/done$/);
    const html = await ok.text();
    assert.ok(html.includes("Thank you"));
    assert.match(html, /class="order-number">1</);
    assert.ok(!html.includes("jana@example.com")); // the page shows no personal data
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
