import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { addToBasket, getBasket } from "../src/basket.ts";
import { getSizes, insertProduct } from "../src/products.ts";

/** The stock of a tea in the default 100 g size, which is what a basket line without a size buys. */
function stockOf(db: ReturnType<typeof openDb>, id: number): number {
  return getSizes(db, id).find((s) => s.grams === 100)!.stock;
}
import { placeOrder } from "../src/orders.ts";
import { createFakePayments } from "../src/payment.ts";

const form = {
  name: "Jana Nováková",
  street: "Dlouhá 12",
  city: "Praha",
  postcode: "110 00",
  country: "Czechia",
  email: "jana@example.com",
};
const base = { kind: "green" as const, photo: "x.svg", text: "t" };

function shop() {
  const db = openDb(":memory:");
  const a = insertProduct(db, { ...base, slug: "a", name: "Tea A", priceHellers: 10000, stock: 5 });
  const b = insertProduct(db, { ...base, slug: "b", name: "Tea B", priceHellers: 25050, stock: 3 });
  return { db, a, b };
}

test("a good payment saves the order with lines, prices, address, email, status new, and lowers the stock", async () => {
  const { db, a, b } = shop();
  addToBasket(db, "s1", a, 2);
  addToBasket(db, "s1", b, 1);
  const payments = createFakePayments();
  const r = await placeOrder(db, payments, "s1", form);
  assert.equal(r.ok, true);
  if (!r.ok) return;

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(r.orderId) as Record<string, unknown>;
  assert.equal(order.status, "new");
  assert.equal(order.name, form.name);
  assert.equal(order.street, form.street);
  assert.equal(order.city, form.city);
  assert.equal(order.postcode, form.postcode);
  assert.equal(order.country, "Czechia");
  assert.equal(order.email, form.email);
  assert.equal(order.items_hellers, 45050);
  assert.equal(order.shipping_hellers, 9900);
  assert.equal(order.total_hellers, 54950);
  assert.equal(payments.calls[0]!.amountHellers, 54950);

  const lines = db
    .prepare("SELECT product_id, name, price_hellers, quantity FROM order_lines WHERE order_id = ? ORDER BY id")
    .all(r.orderId);
  assert.deepEqual(
    lines.map((l) => ({ ...l })),
    [
      { product_id: a, name: "Tea A", price_hellers: 10000, quantity: 2 },
      { product_id: b, name: "Tea B", price_hellers: 25050, quantity: 1 },
    ],
  );
  assert.equal(stockOf(db, a), 3);
  assert.equal(stockOf(db, b), 2);
  assert.equal(getBasket(db, "s1").lines.length, 0);
});

test("the order keeps the price at that time when the price changes later", async () => {
  const { db, a } = shop();
  addToBasket(db, "s1", a, 1);
  const r = await placeOrder(db, createFakePayments(), "s1", form);
  assert.ok(r.ok);
  db.prepare("UPDATE products SET price_hellers = 99999, name = 'Renamed' WHERE id = ?").run(a);
  const line = db.prepare("SELECT name, price_hellers FROM order_lines").get() as { name: string; price_hellers: number };
  assert.equal(line.price_hellers, 10000);
  assert.equal(line.name, "Tea A");
});

test("a failed payment leaves no order, the same stock and the basket", async () => {
  const { db, a } = shop();
  addToBasket(db, "s1", a, 2);
  const r = await placeOrder(db, createFakePayments({ outcome: "fail" }), "s1", form);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, "payment");
  assert.equal((db.prepare("SELECT count(*) AS n FROM orders").get() as { n: number }).n, 0);
  assert.equal((db.prepare("SELECT count(*) AS n FROM order_lines").get() as { n: number }).n, 0);
  assert.equal(stockOf(db, a), 5);
  assert.equal(getBasket(db, "s1").lines[0]!.quantity, 2);
});

test("the magic token fails the payment too", async () => {
  const { db, a } = shop();
  addToBasket(db, "s1", a, 1);
  const r = await placeOrder(db, createFakePayments(), "s1", form, "fail");
  assert.equal(r.ok, false);
  assert.equal(stockOf(db, a), 5);
});

test("an empty basket is not charged", async () => {
  const { db } = shop();
  const payments = createFakePayments();
  const r = await placeOrder(db, payments, "nobody", form);
  assert.equal(r.ok, false);
  assert.equal(payments.calls.length, 0);
});

test("two orders at once cannot take the same last item", async () => {
  const db = openDb(":memory:");
  const last = insertProduct(db, { ...base, slug: "l", name: "Last tea", priceHellers: 10000, stock: 1 });
  addToBasket(db, "s1", last, 1);
  addToBasket(db, "s2", last, 1);
  const payments = createFakePayments();
  const [r1, r2] = await Promise.all([
    placeOrder(db, payments, "s1", form),
    placeOrder(db, payments, "s2", { ...form, name: "Petr" }),
  ]);
  assert.equal([r1, r2].filter((r) => r.ok).length, 1);
  const loser = [r1, r2].find((r) => !r.ok)!;
  assert.ok(!loser.ok && loser.reason === "stock");
  assert.equal(stockOf(db, last), 0);
  assert.equal((db.prepare("SELECT count(*) AS n FROM orders").get() as { n: number }).n, 1);
  assert.equal(payments.refunds.length, 1); // the customer who lost is not charged
});

test("stock never goes below 0 even when the basket asks for more than is left", async () => {
  const db = openDb(":memory:");
  const p = insertProduct(db, { ...base, slug: "p", name: "P", priceHellers: 10000, stock: 2 });
  addToBasket(db, "s1", p, 2);
  addToBasket(db, "s2", p, 2);
  const payments = createFakePayments();
  await Promise.all([placeOrder(db, payments, "s1", form), placeOrder(db, payments, "s2", form)]);
  assert.equal(stockOf(db, p), 0);
});

test("over HTTP: a good payment redirects to the order, a failed one keeps the basket", async () => {
  const { db, a } = shop();
  const payments = createFakePayments();
  const server = createApp({ db, payments });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const add = await fetch(`${url}/basket/add`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `product=${a}&quantity=1`,
    });
    const cookie = add.headers.get("set-cookie")!.split(";")[0]!;
    const post = (extra: Record<string, string> = {}) =>
      fetch(`${url}/checkout`, {
        method: "POST",
        redirect: "manual",
        headers: { "content-type": "application/x-www-form-urlencoded", cookie },
        body: new URLSearchParams({ ...form, ...extra }).toString(),
      });

    const failed = await post({ payment_token: "fail" });
    assert.equal(failed.status, 402);
    assert.ok((await failed.text()).includes("Your basket is kept"));
    assert.equal(stockOf(db, a), 5);
    assert.ok((await (await fetch(`${url}/basket`, { headers: { cookie } })).text()).includes("Tea A"));

    const ok = await post();
    assert.equal(ok.status, 303);
    assert.match(ok.headers.get("location")!, /^\/order\/1\/done$/);
    assert.equal(stockOf(db, a), 4);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
