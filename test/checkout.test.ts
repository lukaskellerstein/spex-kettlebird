import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, makeTestApp, stockOf, type Client } from "./helpers.ts";
import { getOrderByToken, getOrder, cancelOrder, markPaid } from "../src/orders.ts";
import { expireOrders } from "../src/jobs.ts";
import { flushOutbox } from "../src/email/outbox.ts";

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

async function checkout(c: Client, extra: Record<string, string> = {}) {
  const res = await c.post("/checkout", { ...CUSTOMER, ...extra });
  return res;
}

function tokenFrom(location: string, t: ReturnType<typeof makeTestApp>): string {
  const ref = location.split("/fake-pay/")[1]!;
  const p = t.fake.payments.get(ref)!;
  return p.request.successUrl.split("/order/")[1]!.split("?")[0]!;
}

test("full flow: basket -> checkout -> pay -> paid, with one confirmation email", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Teapot", priceCents: 2000, stock: 3 });
  const c = t.client();
  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 2 });

  const form = await c.page("/checkout");
  assert.match(form, /<button>Order and pay · €44\.90<\/button>/, "40 + 4.90 shipping; the button says that the order costs money");

  const res = await checkout(c);
  assert.equal(res.status, 303);
  const payUrl = res.headers.get("location")!;
  assert.match(payUrl, /^http:\/\/shop\.test\/fake-pay\/fake_/);
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 1, "stock is reserved at checkout");

  const token = tokenFrom(payUrl, t);
  let order = getOrderByToken(t.db, token)!;
  assert.equal(order.status, "pending");
  assert.equal(order.totalCents, 4490);
  assert.equal(order.lines[0]!.productName, "Teapot");

  const payPage = await c.page(new URL(payUrl).pathname);
  assert.match(payPage, /€44\.90/);
  const paid = await c.post(`${new URL(payUrl).pathname}/pay`);
  assert.equal(paid.status, 303);
  assert.equal(paid.headers.get("location"), `http://shop.test/order/${token}?from=payment`);

  const orderPage = await c.page(`/order/${token}?from=payment`);
  assert.match(orderPage, /Thank you!/);
  assert.equal(c.cookies.get("kb_basket"), undefined, "basket is empty after payment");

  order = getOrderByToken(t.db, token)!;
  assert.equal(order.status, "paid");
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);
  const mail = t.mail.sent[0]!;
  assert.equal(mail.to, "ada@example.com");
  assert.match(mail.subject, new RegExp(`order ${order.number} confirmed`));
  assert.match(mail.text, /2 x Teapot/);
  assert.match(mail.text, /€44\.90/);
  assert.match(mail.text, new RegExp(`/order/${token}`));

  // A second "paid" signal changes nothing and sends nothing.
  assert.equal(markPaid(t.db, order.id, new Date()), false);
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);
});

test("shop gets a notice email when SHOP_NOTIFY_EMAIL is set", async () => {
  const t = makeTestApp({ env: { SHOP_NOTIFY_EMAIL: "owners@kettlebird.test" } });
  const cup = addProduct(t.db, { name: "Cup", priceCents: 900 });
  const c = t.client();
  await c.post("/basket/add", { variant: cup.variantIds[0]!, quantity: 1 });
  const res = await checkout(c, { note: "Please wrap it." });
  await c.post(`${new URL(res.headers.get("location")!).pathname}/pay`);
  await flushOutbox(t.deps);
  const notice = t.mail.sent.find((m) => m.to === "owners@kettlebird.test");
  assert.ok(notice);
  assert.match(notice.text, /Please wrap it\./);
  assert.match(notice.text, /\/admin\/orders\/\d+/);
});

test("checkout form errors keep what the customer typed", async () => {
  const t = makeTestApp();
  const cup = addProduct(t.db, { name: "Cup" });
  const c = t.client();
  await c.post("/basket/add", { variant: cup.variantIds[0]!, quantity: 1 });
  const res = await checkout(c, { email: "not-an-email", city: "", name: "Ada <b>" });
  assert.equal(res.status, 422);
  const page = await res.text();
  assert.match(page, /does not look right/);
  assert.match(page, /Please give your town or city/);
  assert.match(page, /value="Ada &lt;b&gt;"/);
  assert.equal(stockOf(t.db, cup.variantIds[0]!), 10, "nothing is reserved");
});

test("empty basket cannot check out", async () => {
  const t = makeTestApp();
  const c = t.client();
  assert.equal((await c.get("/checkout")).headers.get("location"), "/basket");
  assert.equal((await checkout(c)).headers.get("location"), "/basket");
});

test("cannot oversell: the second buyer of the last item is sent back to the basket", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Last Teapot", stock: 1 });
  const a = t.client();
  const b = t.client();
  await a.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  await b.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  assert.equal((await checkout(a)).status, 303);
  const res = await checkout(b);
  assert.equal(res.headers.get("location"), "/basket");
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 0);
  const basket = await b.page("/basket");
  assert.match(basket, /Out of stock right now/);
  assert.doesNotMatch(basket, /href="\/checkout"/, "no way to checkout while it is out of stock");
  assert.equal(b.cookies.get("kb_basket"), `${pot.variantIds[0]}:1`, "the item stays in the basket");
});

test("an unpaid order expires and gives the stock back", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Teapot", stock: 2 });
  const c = t.client();
  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 2 });
  const res = await checkout(c);
  const token = tokenFrom(res.headers.get("location")!, t);
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 0);

  t.advanceMinutes(10);
  await expireOrders(t.deps);
  assert.equal(getOrderByToken(t.db, token)!.status, "pending", "still inside the hold time");

  t.advanceMinutes(60);
  await expireOrders(t.deps);
  assert.equal(getOrderByToken(t.db, token)!.status, "cancelled");
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 2);
  // The old payment page cannot be paid any more.
  const ref = res.headers.get("location")!.split("/fake-pay/")[1]!;
  assert.equal(t.fake.payments.get(ref)!.state, "expired");
});

test("leaving the payment page cancels the order and keeps the basket", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Teapot", stock: 2 });
  const c = t.client();
  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  const res = await checkout(c);
  const path = new URL(res.headers.get("location")!).pathname;
  const token = tokenFrom(res.headers.get("location")!, t);
  const back = await c.post(`${path}/cancel`);
  const cancelPath = new URL(back.headers.get("location")!).pathname;
  const after = await c.get(cancelPath);
  assert.equal(after.headers.get("location"), "/basket?msg=cancelled");
  assert.equal(getOrderByToken(t.db, token)!.status, "cancelled");
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 2);
  assert.match(await c.page("/basket?msg=cancelled"), /payment was cancelled/);
});

test("a payment that arrives after expiry still counts, with a note for the owners", () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Teapot", stock: 1 });
  const id = Number(
    t.db
      .prepare(
        `INSERT INTO orders (token, status, customer_name, email, address_line1, postal_code, city,
          subtotal_cents, shipping_cents, total_cents, currency, payment_provider, created_at)
         VALUES ('tok', 'pending', 'A', 'a@example.com', 'x', '1', 'y', 1000, 0, 1000, 'EUR', 'fake', '2026-12-01')`,
      )
      .run().lastInsertRowid,
  );
  t.db
    .prepare(
      "INSERT INTO order_lines (order_id, variant_id, product_name, unit_price_cents, quantity, line_total_cents) VALUES (?, ?, 'Teapot', 1000, 1, 1000)",
    )
    .run(id, pot.variantIds[0]!);
  t.db.prepare("UPDATE variants SET stock = 0").run();
  cancelOrder(t.db, id, new Date());
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 1);
  assert.ok(markPaid(t.db, id, new Date()));
  const o = getOrder(t.db, id)!;
  assert.equal(o.status, "paid");
  assert.match(o.adminNote, /after the order had expired/);
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 0);
});

test("unknown order token is 404", async () => {
  const t = makeTestApp();
  assert.equal((await t.client().get("/order/nope")).status, 404);
});

test("failed email is kept and sent again later", async () => {
  const t = makeTestApp();
  const cup = addProduct(t.db, { name: "Cup" });
  const c = t.client();
  await c.post("/basket/add", { variant: cup.variantIds[0]!, quantity: 1 });
  t.mail.failNext = 1000; // The mail server is down.
  const res = await checkout(c);
  await c.post(`${new URL(res.headers.get("location")!).pathname}/pay`);
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 0);
  const row = t.db.prepare("SELECT status, attempts, last_error FROM emails").get() as {
    status: string;
    attempts: number;
    last_error: string;
  };
  assert.equal(row.status, "pending");
  assert.ok(row.attempts >= 1);
  assert.match(row.last_error, /SMTP is down/);
  t.mail.failNext = 0; // The mail server is back.
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);
});
