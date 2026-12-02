import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { createUser } from "../src/auth.ts";
import { openDb } from "../src/db.ts";
import { addToBasket } from "../src/basket.ts";
import { buildConfirmation } from "../src/confirmation.ts";
import { getOrder, placeOrder } from "../src/orders.ts";
import { createFakePayments } from "../src/payment.ts";
import { insertProduct } from "../src/products.ts";
import type { Email, MailProvider } from "../src/mail.ts";

const form = {
  name: "Jana Nováková",
  street: "Dlouhá 12",
  city: "Praha",
  postcode: "110 00",
  country: "Czechia",
  email: "jana@example.com",
};

async function order() {
  const db = openDb(":memory:");
  createUser(db, "owner@example.com", "a long enough password");
  const tea = insertProduct(db, { kind: "green", photo: "x.svg", text: "t", priceHellers: 10000, slug: "a", name: "Sencha", stock: 5 });
  db.prepare("UPDATE product_sizes SET stock = 5 WHERE product_id = ? AND grams = 250").run(tea);
  const pot = insertProduct(db, { kind: "teapot", photo: "x.svg", text: "t", priceHellers: 50000, slug: "p", name: "Pot", stock: 2 });
  addToBasket(db, "s1", tea, 1, 250);
  addToBasket(db, "s1", pot, 1);
  const sent: Email[] = [];
  const mail: MailProvider = { async send(e) { sent.push(e); } };
  const r = await placeOrder(db, createFakePayments(), "s1", form, undefined, mail);
  assert.ok(r.ok);
  return { db, orderId: r.ok ? r.orderId : 0, sent };
}

test("A7: the order lines store the size; a teapot has none", async () => {
  const { db, orderId } = await order();
  const lines = getOrder(db, orderId)!.lines;
  assert.deepEqual(lines.map((l) => [l.name, l.grams]), [["Sencha", 250], ["Pot", 0]]);
});

test("A7: the email shows the size", async () => {
  const { db, orderId, sent } = await order();
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.body, /1 x Sencha \(250 g\), /);
  assert.match(sent[0]!.body, /1 x Pot, /);
  assert.ok(!buildConfirmation(getOrder(db, orderId)!).body.includes("Pot (0 g)"));
});

test("A7: the order page in the back office shows the size", async () => {
  const { db, orderId } = await order();
  const server = createApp({ db, sessionSecret: "s" });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const login = await fetch(`${base}/admin/login`, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ email: "owner@example.com", password: "a long enough password" }),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const html = await (await fetch(`${base}/admin/orders/${orderId}`, { headers: { cookie } })).text();
    assert.match(html, /Sencha \(250 g\)/);
    assert.ok(!html.includes("(0 g)"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
