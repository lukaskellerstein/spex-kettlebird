import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/db.ts";
import { addToBasket } from "../src/basket.ts";
import { getProduct, getSizes, insertProduct } from "../src/products.ts";
import { placeOrder } from "../src/orders.ts";
import { createFakePayments } from "../src/payment.ts";
import { config } from "../src/config.ts";

const form = {
  name: "Jana Nováková",
  street: "Dlouhá 12",
  city: "Praha",
  postcode: "110 00",
  country: "Czechia",
  email: "jana@example.com",
};

function shop() {
  const db = openDb(":memory:");
  const tea = insertProduct(db, { kind: "green", photo: "x.svg", text: "t", slug: "a", name: "Tea A", priceHellers: 10000, stock: 5 });
  db.prepare("UPDATE product_sizes SET stock = 4 WHERE product_id = ? AND grams = 250").run(tea);
  const pot = insertProduct(db, { kind: "teapot", photo: "x.svg", text: "t", slug: "p", name: "Pot", priceHellers: 50000, stock: 2 });
  return { db, tea, pot };
}

test("A6: payment and total use the price of the size; only that size's stock goes down", async () => {
  const { db, tea, pot } = shop();
  addToBasket(db, "s1", tea, 2, 250); // 2 x 250 Kč
  addToBasket(db, "s1", tea, 1, 100); // 1 x 100 Kč
  addToBasket(db, "s1", pot, 1);
  const payments = createFakePayments();
  const r = await placeOrder(db, payments, "s1", form);
  assert.equal(r.ok, true);
  assert.equal(payments.calls[0]!.amountHellers, 2 * 25000 + 10000 + 50000 + config.shippingFeeHellers);

  const stock = Object.fromEntries(getSizes(db, tea).map((s) => [s.grams, s.stock]));
  assert.deepEqual(stock, { 50: 0, 100: 4, 250: 2 });
  assert.equal(getProduct(db, pot)!.stock, 1);
  const lines = db.prepare("SELECT grams, price_hellers, quantity FROM order_lines ORDER BY id").all();
  assert.deepEqual(
    lines.map((l) => ({ ...l })),
    [
      { grams: 250, price_hellers: 25000, quantity: 2 },
      { grams: 100, price_hellers: 10000, quantity: 1 },
      { grams: 0, price_hellers: 50000, quantity: 1 },
    ],
  );
});

test("A6: when a size is gone at the last moment, nothing is saved, stock stays, payment is given back", async () => {
  const { db, tea } = shop();
  addToBasket(db, "s1", tea, 3, 250);
  db.prepare("UPDATE product_sizes SET stock = 1 WHERE product_id = ? AND grams = 250").run(tea);
  // the basket line is cut to the stock now, so take the stock after the line was read
  const payments = createFakePayments();
  const realCharge = payments.charge.bind(payments);
  payments.charge = async (req) => {
    db.prepare("UPDATE product_sizes SET stock = 0 WHERE product_id = ? AND grams = 250").run(tea);
    return realCharge(req);
  };
  const r = await placeOrder(db, payments, "s1", form);
  assert.equal(r.ok, false);
  assert.equal((db.prepare("SELECT count(*) AS n FROM orders").get() as { n: number }).n, 0);
  assert.equal(getSizes(db, tea).find((s) => s.grams === 250)!.stock, 0); // never below 0
  assert.equal(payments.refunds.length, 1);
});
