import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, makeTestApp } from "./helpers.ts";
import { parseBasket, quoteBasket, serializeBasket } from "../src/store/basket.ts";
import { setShipping } from "../src/settings.ts";

test("home lists visible products grouped by kind, never hidden ones", async () => {
  const t = makeTestApp();
  addProduct(t.db, { name: "Sencha", kind: "green" });
  addProduct(t.db, { name: "Assam <Strong>", kind: "black" });
  addProduct(t.db, { name: "Old Darjeeling", kind: "black", hidden: true });
  addProduct(t.db, { name: "Clay Teapot", kind: "teaware", stock: 0 });
  const page = await t.client().page("/");
  assert.match(page, /id="green"[\s\S]*Sencha/);
  assert.match(page, /id="black"[\s\S]*Assam &lt;Strong&gt;/);
  assert.doesNotMatch(page, /Old Darjeeling/);
  assert.doesNotMatch(page, /id="oolong"/, "empty kinds are not shown");
  assert.ok(page.indexOf('id="green"') < page.indexOf('id="black"'), "kinds keep their order");
  assert.match(page, /Clay Teapot[\s\S]*Out of stock/);
});

test("product page shows details; hidden product is 404", async () => {
  const t = makeTestApp();
  const shown = addProduct(t.db, { name: "Milk Oolong", kind: "oolong", priceCents: 1290, description: "Creamy.\n\nSecond paragraph." });
  const hidden = addProduct(t.db, { name: "Secret Tea", kind: "green", hidden: true });
  const c = t.client();
  const page = await c.page(`/products/${shown.slug}`);
  assert.match(page, /<h1>Milk Oolong<\/h1>/);
  assert.match(page, /€12\.90/);
  assert.match(page, /<p>Second paragraph\.<\/p>/);
  assert.match(page, /Add to basket/);
  assert.equal((await c.get(`/products/${hidden.slug}`)).status, 404);
  assert.equal((await c.get("/products/nothing-here")).status, 404);
});

test("out-of-stock product has no add button", async () => {
  const t = makeTestApp();
  const p = addProduct(t.db, { name: "Glass Cup", stock: 0 });
  const page = await t.client().page(`/products/${p.slug}`);
  assert.doesNotMatch(page, /Add to basket/);
  assert.match(page, /Out of stock/);
});

test("basket cookie parsing ignores junk and caps quantities", () => {
  assert.deepEqual(parseBasket("1:2,abc,3:999,1:5,4:0,<x>"), [
    { variantId: 1, quantity: 2 },
    { variantId: 3, quantity: 99 },
  ]);
  assert.deepEqual(parseBasket(undefined), []);
  assert.equal(serializeBasket([{ variantId: 7, quantity: 3 }]), "7:3");
});

test("add, update, remove in the basket", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Teapot", priceCents: 3000, stock: 5 });
  const cup = addProduct(t.db, { name: "Cup", priceCents: 800, stock: 10 });
  const c = t.client();
  let res = await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 2 });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/basket?msg=added");
  await c.post("/basket/add", { variant: cup.variantIds[0]!, quantity: 1 });
  let page = await c.page("/basket");
  assert.match(page, /Teapot/);
  assert.match(page, /€68\.00/, "2 x 30 + 8 = 68 subtotal");
  assert.match(page, /Free/, "free shipping from 50 by default");

  // Change the teapot to 1.
  res = await c.post("/basket/update", { [`qty_${pot.variantIds[0]}`]: 1, [`qty_${cup.variantIds[0]}`]: 1, update: 1 });
  page = await c.page("/basket");
  assert.match(page, /€38\.00/);

  // Remove the cup.
  await c.post("/basket/update", { remove: cup.variantIds[0]! });
  page = await c.page("/basket");
  assert.doesNotMatch(page, />Cup</);
  assert.match(page, /€4\.90/, "shipping is charged below the threshold");
  assert.match(page, /Add €20\.00 more for free shipping/);
});

test("basket never holds more than the stock", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Teapot", stock: 2 });
  const c = t.client();
  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 5 });
  assert.equal(c.cookies.get("kb_basket"), `${pot.variantIds[0]}:2`);
});

test("adding a hidden or out-of-stock item is refused", async () => {
  const t = makeTestApp();
  const hidden = addProduct(t.db, { name: "Gone", hidden: true });
  const empty = addProduct(t.db, { name: "Empty", stock: 0 });
  const c = t.client();
  assert.equal((await c.post("/basket/add", { variant: hidden.variantIds[0]!, quantity: 1 })).status, 409);
  assert.equal((await c.post("/basket/add", { variant: empty.variantIds[0]!, quantity: 1 })).status, 409);
  assert.equal(c.cookies.get("kb_basket"), undefined);
});

test("quote keeps short and hidden items, leaves them out of the total, and drops only deleted items", () => {
  const t = makeTestApp();
  const a = addProduct(t.db, { name: "A", priceCents: 1000, stock: 1 });
  const b = addProduct(t.db, { name: "B", priceCents: 500, stock: 5, hidden: true });
  const c = addProduct(t.db, { name: "C", priceCents: 1200, stock: 0 });
  const d = addProduct(t.db, { name: "D", priceCents: 800, stock: 4 });
  const q = quoteBasket(t.db, [
    { variantId: a.variantIds[0]!, quantity: 3 },
    { variantId: b.variantIds[0]!, quantity: 1 },
    { variantId: 9999, quantity: 1 },
    { variantId: c.variantIds[0]!, quantity: 1 },
    { variantId: d.variantIds[0]!, quantity: 2 },
  ]);
  assert.deepEqual(
    q.lines.map((l) => [l.name, l.quantity, l.problem]),
    [
      ["A", 3, "We have only 1 right now. Lower the quantity to order it."],
      ["B", 1, "We do not sell this right now."],
      ["C", 1, "Out of stock right now."],
      ["D", 2, null],
    ],
  );
  assert.equal(q.canOrder, false);
  assert.deepEqual(q.changes, ["An item is no longer sold, so we took it out."], "only the deleted item is gone");
  assert.equal(q.items.length, 4, "the basket keeps every item we still know");
  assert.equal(q.subtotalCents, 1600, "only D counts");
  assert.equal(q.shippingCents, 490);
  assert.equal(q.totalCents, 2090);
});

test("quote counts stock that the customer's own unpaid order holds", () => {
  const t = makeTestApp();
  const a = addProduct(t.db, { name: "A", priceCents: 1000, stock: 0 });
  const items = [{ variantId: a.variantIds[0]!, quantity: 2 }];
  assert.equal(quoteBasket(t.db, items).canOrder, false);
  const q = quoteBasket(t.db, items, new Map([[a.variantIds[0]!, 2]]));
  assert.equal(q.canOrder, true);
  assert.equal(q.lines[0]!.available, 2);
  assert.equal(q.subtotalCents, 2000);
});

test("shipping: flat rate, free at the threshold, never free when unset", () => {
  const t = makeTestApp();
  const a = addProduct(t.db, { name: "A", priceCents: 2500, stock: 10 });
  const items = [{ variantId: a.variantIds[0]!, quantity: 2 }];
  assert.equal(quoteBasket(t.db, items).shippingCents, 0, "5000 >= 5000 ships free");
  setShipping(t.db, { rateCents: 600, freeFromCents: null });
  assert.equal(quoteBasket(t.db, items).shippingCents, 600);
  assert.equal(quoteBasket(t.db, []).shippingCents, 0, "empty basket has no shipping");
});

test("a new store is in Kč: 99 Kč shipping, free from 1 000 Kč", async () => {
  const t = makeTestApp({ storeDefaults: true });
  const pot = addProduct(t.db, { name: "Teapot", priceCents: 99999, stock: 5 });
  const pin = addProduct(t.db, { name: "Pin", priceCents: 1, stock: 5 });
  const c = t.client();

  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  let page = await c.page("/basket");
  assert.match(page, /Shipping within Czechia/);
  assert.match(page, /99,00\sKč/, "999,99 Kč pays 99 Kč shipping");
  assert.match(page, /Add 0,01\sKč more for free shipping/);

  await c.post("/basket/add", { variant: pin.variantIds[0]!, quantity: 1 });
  page = await c.page("/basket");
  assert.match(page, /1\s000,00\sKč/, "the subtotal is exactly 1 000 Kč");
  assert.match(page, /<td class="num">Free<\/td>/, "exactly 1 000 Kč ships free");
  assert.doesNotMatch(page, /more for free shipping/);
});
