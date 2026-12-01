// The basket stays until the order is placed.
// A customer put three teas in the basket, came back the next morning, and the basket was empty:
// the basket page took out every item that was short at that moment, for good.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, makeTestApp, stockOf, type Client } from "./helpers.ts";
import { expireOrders } from "../src/jobs.ts";
import { getOrderByToken } from "../src/orders.ts";
import { refreshPayment } from "../src/payments/sync.ts";

const CUSTOMER = {
  name: "Ada Brew",
  email: "ada@example.com",
  phone: "",
  addressLine1: "1 Leaf Lane",
  addressLine2: "",
  postalCode: "12345",
  city: "Teaton",
  note: "",
};

type T = ReturnType<typeof makeTestApp>;

/** Start a checkout. Returns the fake payment ref and the order token. */
async function startCheckout(t: T, c: Client): Promise<{ ref: string; token: string }> {
  const res = await c.post("/checkout", CUSTOMER);
  assert.equal(res.status, 303);
  const ref = res.headers.get("location")!.split("/fake-pay/")[1]!;
  assert.ok(ref, `expected the payment page, got ${res.headers.get("location")}`);
  const token = t.fake.payments.get(ref)!.request.successUrl.split("/order/")[1]!.split("?")[0]!;
  return { ref, token };
}

function orderCount(t: T): number {
  return (t.db.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number }).n;
}

function threeTeas(t: T, stock = 1) {
  return ["Sencha", "Assam", "Rooibos"].map((name) => addProduct(t.db, { name, kind: "green", stock }).variantIds[0]!);
}

test("another customer's unpaid order holds the stock: the basket keeps the items, and they come back", async () => {
  const t = makeTestApp();
  const teas = threeTeas(t);
  const ana = t.client();
  const bob = t.client();
  for (const id of teas) await ana.post("/basket/add", { variant: id, quantity: 1 });
  const before = ana.cookies.get("kb_basket");
  for (const id of teas) await bob.post("/basket/add", { variant: id, quantity: 1 });
  await startCheckout(t, bob);

  // Evening: Bob's order holds all three teas.
  const evening = await ana.page("/basket");
  assert.equal((evening.match(/Out of stock right now/g) ?? []).length, 3);
  assert.doesNotMatch(evening, /href="\/checkout"/);
  assert.equal(ana.cookies.get("kb_basket"), before, "nothing leaves the basket");
  assert.equal((await ana.get("/checkout")).headers.get("location"), "/basket");
  assert.equal(ana.cookies.get("kb_basket"), before);

  // Next morning: Bob never paid, so the hold ended.
  t.advanceMinutes(12 * 60);
  await expireOrders(t.deps);
  const morning = await ana.page("/basket");
  assert.doesNotMatch(morning, /right now/);
  assert.match(morning, /href="\/checkout"/);
  assert.equal(ana.cookies.get("kb_basket"), before);
  await startCheckout(t, ana);
  assert.deepEqual(
    teas.map((id) => stockOf(t.db, id)),
    [0, 0, 0],
  );
});

test("Back from the payment page: the basket stays, and a new checkout replaces the old order", async () => {
  const t = makeTestApp();
  const teas = threeTeas(t);
  const c = t.client();
  for (const id of teas) await c.post("/basket/add", { variant: id, quantity: 1 });
  const first = await startCheckout(t, c);
  assert.deepEqual(
    teas.map((id) => stockOf(t.db, id)),
    [0, 0, 0],
    "the first order holds the stock",
  );

  // The browser's Back button goes to the checkout page. The held items are the customer's own.
  assert.equal((await c.get("/checkout")).status, 200);
  const basket = await c.page("/basket");
  assert.doesNotMatch(basket, /right now/);
  assert.equal(c.cookies.get("kb_basket"), teas.map((id) => `${id}:1`).join(","));

  // They change their mind about one tea and check out again.
  await c.post("/basket/update", { remove: teas[2]! });
  const second = await startCheckout(t, c);
  assert.notEqual(second.token, first.token);
  assert.equal(getOrderByToken(t.db, first.token)!.status, "cancelled", "the old order is stopped");
  assert.equal(t.fake.payments.get(first.ref)!.state, "expired", "its payment page no longer takes money");
  assert.deepEqual(
    teas.map((id) => stockOf(t.db, id)),
    [0, 0, 1],
    "only the new order holds stock",
  );

  // They pay the new order. Now the basket goes.
  await c.post(`/fake-pay/${second.ref}/pay`);
  await c.page(`/order/${second.token}?from=payment`);
  assert.equal(c.cookies.get("kb_basket"), undefined);
  assert.equal(c.cookies.get("kb_order"), undefined);
});

test("paid in another tab, then checkout again: no second order", async () => {
  const t = makeTestApp();
  const [tea] = threeTeas(t, 5);
  const c = t.client();
  await c.post("/basket/add", { variant: tea!, quantity: 2 });
  const first = await startCheckout(t, c);

  // The payment service has the money, but the store does not know yet.
  t.fake.pay(first.ref);
  const res = await c.post("/checkout", CUSTOMER);
  assert.equal(res.headers.get("location"), `/order/${first.token}?from=payment`);
  assert.equal(orderCount(t), 1);
  assert.equal(stockOf(t.db, tea!), 3);
  assert.equal(getOrderByToken(t.db, first.token)!.status, "paid");
  assert.equal(
    (await c.get(`/order/${first.token}/cancel`)).headers.get("location"),
    `/order/${first.token}?from=payment`,
    "the old tab's cancel link shows the paid order, not the basket",
  );

  // Paid, and the store knows it, but the customer closed the tab before the thank-you page.
  const t2 = makeTestApp();
  const [tea2] = threeTeas(t2, 5);
  const c2 = t2.client();
  await c2.post("/basket/add", { variant: tea2!, quantity: 1 });
  const order = await startCheckout(t2, c2);
  t2.fake.pay(order.ref);
  await refreshPayment(t2.deps, getOrderByToken(t2.db, order.token)!); // As a webhook does.
  assert.equal(getOrderByToken(t2.db, order.token)!.status, "paid");
  // Back to the old checkout tab: it shows the order, and its items leave the basket.
  assert.equal((await c2.get("/checkout")).headers.get("location"), `/order/${order.token}?from=payment`);
  assert.equal(c2.cookies.get("kb_basket"), undefined);
  assert.equal(c2.cookies.get("kb_order"), undefined);
  assert.equal((await c2.post("/checkout", CUSTOMER)).headers.get("location"), "/basket", "nothing left to order");
  assert.match(await c2.page(`/order/${order.token}?from=payment`), /Thank you! We have your order/);
  assert.equal(orderCount(t2), 1);
});

test("a tea hidden overnight stays in the basket, and comes back when we show it again", async () => {
  const t = makeTestApp();
  const tea = addProduct(t.db, { name: "Gyokuro", kind: "green", stock: 5 });
  const c = t.client();
  await c.post("/basket/add", { variant: tea.variantIds[0]!, quantity: 2 });

  t.db.prepare("UPDATE products SET hidden = 1 WHERE id = ?").run(tea.id);
  const hidden = await c.page("/basket");
  assert.match(hidden, /We do not sell this right now/);
  assert.doesNotMatch(hidden, /href="\/products\/gyokuro"/, "no link to a page that is not there");
  assert.doesNotMatch(hidden, /Subtotal/, "nothing to add up");
  assert.equal(c.cookies.get("kb_basket"), `${tea.variantIds[0]}:2`);

  t.db.prepare("UPDATE products SET hidden = 0 WHERE id = ?").run(tea.id);
  const shown = await c.page("/basket");
  assert.doesNotMatch(shown, /right now/);
  assert.match(shown, /href="\/checkout"/);
});

test("less stock than the basket wants: the quantity stays until the customer lowers it", async () => {
  const t = makeTestApp();
  const tea = addProduct(t.db, { name: "Darjeeling", kind: "black", priceCents: 900, stock: 5 });
  const cup = addProduct(t.db, { name: "Cup", priceCents: 1000, stock: 5 });
  const c = t.client();
  await c.post("/basket/add", { variant: tea.variantIds[0]!, quantity: 3 });
  await c.post("/basket/add", { variant: cup.variantIds[0]!, quantity: 1 });

  t.db.prepare("UPDATE variants SET stock = 2 WHERE id = ?").run(tea.variantIds[0]!);
  const page = await c.page("/basket");
  assert.match(page, /We have only 2 right now/);
  assert.match(page, /Not in the total/);
  assert.match(page, /€14\.90/, "only the cup counts: 10 + 4.90 shipping");
  assert.match(page, /name="qty_\d+" value="3" min="0" max="99"/, "the input accepts the quantity it shows");
  assert.equal(c.cookies.get("kb_basket"), `${tea.variantIds[0]}:3,${cup.variantIds[0]}:1`);
  assert.equal((await c.post("/checkout", CUSTOMER)).headers.get("location"), "/basket");
  assert.equal(orderCount(t), 0);

  // Adding one more never lowers what is in the basket.
  await c.post("/basket/add", { variant: tea.variantIds[0]!, quantity: 1 });
  assert.equal(c.cookies.get("kb_basket"), `${tea.variantIds[0]}:3,${cup.variantIds[0]}:1`);

  await c.post("/basket/update", { [`qty_${tea.variantIds[0]}`]: 2, [`qty_${cup.variantIds[0]}`]: 1, update: 1 });
  assert.doesNotMatch(await c.page("/basket"), /right now/);
  await startCheckout(t, c);
});

test("a size we deleted leaves the basket, with a message", async () => {
  const t = makeTestApp();
  const tea = addProduct(t.db, { name: "Oolong", kind: "oolong", stock: 5 });
  const cup = addProduct(t.db, { name: "Cup", stock: 5 });
  const c = t.client();
  await c.post("/basket/add", { variant: tea.variantIds[0]!, quantity: 1 });
  await c.post("/basket/add", { variant: cup.variantIds[0]!, quantity: 1 });
  t.db.prepare("DELETE FROM variants WHERE id = ?").run(tea.variantIds[0]!);
  const page = await c.page("/basket");
  assert.match(page, /An item is no longer sold, so we took it out/);
  assert.equal(c.cookies.get("kb_basket"), `${cup.variantIds[0]}:1`);
});

// The customer pays, and closes the tab before the payment service sends them back.

/** The payment service has the money, and its webhook told the store. */
async function paidByWebhook(t: T, order: { ref: string; token: string }): Promise<void> {
  t.fake.pay(order.ref);
  await refreshPayment(t.deps, getOrderByToken(t.db, order.token)!);
  assert.equal(getOrderByToken(t.db, order.token)!.status, "paid");
}

test("paid, but the tab closed before the thank-you page: days later the order leaves the basket", async () => {
  const t = makeTestApp();
  const [sencha, assam, rooibos] = threeTeas(t, 5);
  const ana = t.client();
  await ana.post("/basket/add", { variant: sencha!, quantity: 1 });
  await ana.post("/basket/add", { variant: assam!, quantity: 2 });
  const res = await ana.post("/checkout", CUSTOMER);
  assert.match(res.headers.getSetCookie().join("\n"), /kb_order=[^;]+; Path=\/; Max-Age=2592000;/, "it lasts as long as the basket");
  const ref = res.headers.get("location")!.split("/fake-pay/")[1]!;
  const order = { ref, token: t.fake.payments.get(ref)!.request.successUrl.split("/order/")[1]!.split("?")[0]! };
  await paidByWebhook(t, order);

  t.advanceMinutes(3 * 24 * 60);
  await expireOrders(t.deps);
  const home = await ana.page("/");
  assert.match(home, /Your order KB-\d+ is placed, so its items are no longer in your basket/);
  assert.match(home, new RegExp(`href="/order/${order.token}"`));
  assert.doesNotMatch(home, /class="count"/, "the header shows an empty basket");
  assert.equal(ana.cookies.get("kb_basket"), undefined);
  assert.equal(ana.cookies.get("kb_order"), undefined);
  assert.doesNotMatch(await ana.page("/basket"), /is placed/, "the message shows once");
  assert.equal((await ana.post("/checkout", CUSTOMER)).headers.get("location"), "/basket");
  assert.equal(orderCount(t), 1, "no second order");

  // Bob's first step after he paid is to add another tea. His paid tea leaves first.
  const bob = t.client();
  await bob.post("/basket/add", { variant: sencha!, quantity: 1 });
  await paidByWebhook(t, await startCheckout(t, bob));
  await bob.post("/basket/add", { variant: rooibos!, quantity: 1 });
  assert.equal(bob.cookies.get("kb_basket"), `${rooibos}:1`);
  assert.equal(bob.cookies.get("kb_order"), undefined);
});

test("what the customer added after the checkout stays in the basket", async () => {
  const t = makeTestApp();
  const [sencha, assam] = threeTeas(t, 5);
  const c = t.client();
  await c.post("/basket/add", { variant: sencha!, quantity: 1 });
  const order = await startCheckout(t, c);

  // Back from the payment page: one more Sencha, and an Assam. Then they pay in the old tab.
  await c.post("/basket/add", { variant: sencha!, quantity: 1 });
  await c.post("/basket/add", { variant: assam!, quantity: 1 });
  assert.equal(c.cookies.get("kb_basket"), `${sencha}:2,${assam}:1`);
  await paidByWebhook(t, order);

  const basket = await c.page("/basket");
  assert.match(basket, /is placed, so its items are no longer in your basket/);
  assert.equal(c.cookies.get("kb_basket"), `${sencha}:1,${assam}:1`);
  assert.match(basket, /href="\/checkout"/, "the rest can be ordered");
  await startCheckout(t, c);
  assert.equal(orderCount(t), 2);
});

test("the first step after paying is a form post: the page after it says why the basket changed", async () => {
  const t = makeTestApp();
  const [sencha, assam] = threeTeas(t, 5);
  const c = t.client();
  await c.post("/basket/add", { variant: sencha!, quantity: 1 });
  await paidByWebhook(t, await startCheckout(t, c));

  // Add to basket, in a product tab that was open before the payment. A double click: two posts.
  for (const click of [1, 2]) {
    const res = await c.post("/basket/add", { variant: assam!, quantity: 1 });
    assert.equal(res.headers.get("location"), "/basket?msg=added");
    const placed = res.headers.getSetCookie().filter((h) => h.startsWith("kb_placed="));
    assert.equal(placed.length, 1, `click ${click}: one cookie`);
    assert.match(placed[0]!, /^kb_placed=[^;]+; Path=\/; Max-Age=300; HttpOnly; SameSite=Lax$/, `click ${click}: passes the notice on`);
  }
  const basket = await c.page("/basket?msg=added");
  assert.match(basket, /Your order KB-\d+ is placed, so its items are no longer in your basket/);
  assert.match(basket, /Added to your basket/);
  assert.equal(c.cookies.get("kb_basket"), `${assam}:2`);
  assert.equal(c.cookies.get("kb_placed"), undefined, "the page took the notice");
  assert.doesNotMatch(await c.page("/basket"), /is placed/, "it shows once");
});

test("the placed-order notice goes only to store pages, and only for a placed order", async () => {
  const t = makeTestApp();
  const [sencha] = threeTeas(t, 5);
  const c = t.client();
  await c.post("/basket/add", { variant: sencha!, quantity: 1 });
  const order = await startCheckout(t, c);
  await paidByWebhook(t, order);

  // An old checkout tab goes to the order page. That page shows the order, so no notice waits for later.
  const res = await c.post("/checkout", CUSTOMER);
  assert.equal(res.headers.get("location"), `/order/${order.token}?from=payment`);
  assert.equal(c.cookies.get("kb_placed"), undefined);
  assert.doesNotMatch(await c.page("/"), /is placed/);

  // A cookie with a token that is not a placed order shows nothing, and goes away.
  c.cookies.set("kb_placed", "not-a-token");
  assert.doesNotMatch(await c.page("/"), /is placed/);
  assert.equal(c.cookies.get("kb_placed"), undefined);
});

test("an order that expired unpaid: the store forgets it, and the basket stays", async () => {
  const t = makeTestApp();
  const [tea] = threeTeas(t, 5);
  const c = t.client();
  await c.post("/basket/add", { variant: tea!, quantity: 2 });
  await startCheckout(t, c);
  t.advanceMinutes(t.deps.config.orderHoldMinutes + 1);
  await expireOrders(t.deps);

  const home = await c.page("/");
  assert.doesNotMatch(home, /is placed/);
  assert.equal(c.cookies.get("kb_order"), undefined);
  assert.equal(c.cookies.get("kb_basket"), `${tea}:2`);
  await startCheckout(t, c);
});

test("an old order's thank-you link does not touch the basket", async () => {
  const t = makeTestApp();
  const [sencha, assam] = threeTeas(t, 5);
  const c = t.client();
  await c.post("/basket/add", { variant: sencha!, quantity: 1 });
  const first = await startCheckout(t, c);
  await c.post(`/fake-pay/${first.ref}/pay`);
  await c.page(`/order/${first.token}?from=payment`);
  assert.equal(c.cookies.get("kb_basket"), undefined);

  // A week later, a new basket. The old link comes back from the browser history.
  await c.post("/basket/add", { variant: sencha!, quantity: 1 });
  await c.post("/basket/add", { variant: assam!, quantity: 1 });
  await c.page(`/order/${first.token}?from=payment`);
  assert.equal(c.cookies.get("kb_basket"), `${sencha}:1,${assam}:1`);
});
