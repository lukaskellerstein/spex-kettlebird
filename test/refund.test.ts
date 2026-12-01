import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, hiddenField, loggedIn, makeTestApp, stockOf } from "./helpers.ts";
import { getOrder, markShipped } from "../src/orders.ts";
import { flushOutbox } from "../src/email/outbox.ts";
import { applyPaymentStatus } from "../src/payments/sync.ts";
import { StripeProvider } from "../src/payments/stripe.ts";

type TestApp = ReturnType<typeof makeTestApp>;

/** A customer buys one teapot (30.00 + 4.90 shipping) and pays. */
async function paidOrder(t: TestApp, opts: { pay?: boolean } = {}) {
  const pot = addProduct(t.db, { name: "Teapot", priceCents: 3000, stock: 5 });
  const shopper = t.client();
  await shopper.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  const res = await shopper.post("/checkout", {
    name: "Ada Brew",
    email: "ada@example.com",
    addressLine1: "1 Leaf Lane",
    postalCode: "123",
    city: "Teaton",
  });
  assert.equal(res.status, 303);
  const location = res.headers.get("location")!;
  const order = t.db.prepare("SELECT id, token FROM orders ORDER BY id DESC").get() as { id: number; token: string };
  if (opts.pay !== false && location.includes("/fake-pay/")) await shopper.post(`${new URL(location).pathname}/pay`);
  return { orderId: order.id, token: order.token, variantId: pot.variantIds[0]!, shopper };
}

test("cancel and refund: the money goes back, the stock comes back, the customer gets an email", async () => {
  const t = makeTestApp();
  const { orderId, token, variantId, shopper } = await paidOrder(t);
  assert.equal(getOrder(t.db, orderId)!.status, "paid");
  assert.equal(stockOf(t.db, variantId), 4);
  await flushOutbox(t.deps);
  t.mail.sent.length = 0;

  const { c, csrf } = await loggedIn(t);
  const detail = await c.page(`/admin/orders/${orderId}`);
  assert.match(detail, /Cancel and refund/);
  assert.match(detail, /name="email" value="1" checked/);

  const res = await c.post(`/admin/orders/${orderId}/cancel`, { _csrf: csrf, email: "1" });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), `/admin/orders/${orderId}?msg=cancelled`);

  const o = getOrder(t.db, orderId)!;
  assert.equal(o.status, "cancelled");
  assert.equal(o.refundedCents, 3490);
  assert.match(o.refundRef!, /^fake_re_/);
  assert.ok(o.refundedAt && o.cancelledAt);
  assert.equal(o.adminNote, "", "a normal refund leaves no warning note");
  assert.equal(stockOf(t.db, variantId), 5);
  assert.equal(t.fake.refunds.size, 1);

  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);
  const mail = t.mail.sent[0]!;
  assert.equal(mail.to, "ada@example.com");
  assert.match(mail.subject, /order KB-\d+ cancelled/);
  assert.match(mail.text, /34[.,]90/);

  const after = await c.page(`/admin/orders/${orderId}?msg=cancelled`);
  assert.match(after, /Order cancelled\. The money goes back/);
  assert.match(after, /Refunded/);
  assert.doesNotMatch(after, /Cancel and refund/);
  assert.doesNotMatch(after, /Mark as shipped/);
  assert.match(await c.page("/admin?status=cancelled"), /refunded/);
  assert.match(await shopper.page(`/order/${token}`), /We sent .*34[.,]90.* back/);

  // A second click, or shipping it after all, changes nothing.
  const again = await c.post(`/admin/orders/${orderId}/cancel`, { _csrf: csrf, email: "1" });
  assert.equal(again.status, 303);
  assert.equal(t.fake.refunds.size, 1);
  assert.equal(stockOf(t.db, variantId), 5);
  assert.equal((await c.post(`/admin/orders/${orderId}/ship`, { _csrf: csrf })).status, 409);
});

test("cancel and refund without the email box sends no email", async () => {
  const t = makeTestApp();
  const { orderId } = await paidOrder(t);
  await flushOutbox(t.deps);
  t.mail.sent.length = 0;
  const { c, csrf } = await loggedIn(t);
  assert.equal((await c.post(`/admin/orders/${orderId}/cancel`, { _csrf: csrf })).status, 303);
  assert.equal(getOrder(t.db, orderId)!.status, "cancelled");
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 0);
});

test("only an order that waits to ship can be cancelled and refunded", async () => {
  const t = makeTestApp();
  const unpaid = await paidOrder(t, { pay: false });
  const shipped = await paidOrder(t);
  markShipped(t.db, shipped.orderId, t.deps.clock());
  const { c, csrf } = await loggedIn(t);

  assert.doesNotMatch(await c.page(`/admin/orders/${unpaid.orderId}`), /Cancel and refund/);
  assert.doesNotMatch(await c.page(`/admin/orders/${shipped.orderId}`), /Cancel and refund/);
  for (const id of [unpaid.orderId, shipped.orderId]) {
    const res = await c.post(`/admin/orders/${id}/cancel`, { _csrf: csrf, email: "1" });
    assert.equal(res.status, 409);
    assert.match(await res.text(), /not waiting to ship/);
  }
  assert.equal(t.fake.refunds.size, 0);
  assert.equal(getOrder(t.db, unpaid.orderId)!.status, "pending");
  assert.equal(getOrder(t.db, shipped.orderId)!.status, "shipped");
  assert.equal((await c.post(`/admin/orders/${shipped.orderId}/cancel`, {})).status, 403, "needs the CSRF token");
});

test("a late 'paid' signal does not bring a refunded order back", async () => {
  const t = makeTestApp();
  const { orderId, variantId } = await paidOrder(t);
  const { c, csrf } = await loggedIn(t);
  await c.post(`/admin/orders/${orderId}/cancel`, { _csrf: csrf });
  applyPaymentStatus(t.deps, orderId, { state: "paid", amountCents: 3490, currency: "EUR" });
  assert.equal(getOrder(t.db, orderId)!.status, "cancelled");
  assert.equal(stockOf(t.db, variantId), 5);
});

// ---- Stripe ----

type Call = { url: string; method: string; headers: Record<string, string>; body: string };
type Reply = { status?: number; json: unknown };

/**
 * A store on a pretend Stripe API. Checkout and the session work as usual;
 * `refunds` answers the calls to /v1/refunds.
 */
function stripeStore(refunds: (call: Call) => Reply) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      url: String(url),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: String(init?.body ?? ""),
    };
    calls.push(call);
    let r: Reply;
    if (call.url.includes("/v1/refunds")) r = refunds(call);
    else if (call.method === "POST") r = { json: { id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" } };
    else {
      r = {
        json: { id: "cs_test_1", status: "complete", payment_status: "paid", amount_total: 3490, currency: "eur", payment_intent: "pi_1" },
      };
    }
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const t = makeTestApp({
    env: { PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x" },
    payments: new StripeProvider("sk_test_x", fetchFn),
  });
  return { t, calls };
}

async function stripePaidOrder(t: TestApp) {
  const o = await paidOrder(t);
  applyPaymentStatus(t.deps, o.orderId, { state: "paid", amountCents: 3490, currency: "eur" });
  assert.equal(getOrder(t.db, o.orderId)!.status, "paid");
  return o;
}

test("Stripe: the refund goes to the order's payment, once", async () => {
  const { t, calls } = stripeStore(() => ({ json: { id: "re_1", amount: 3490, currency: "eur", status: "succeeded" } }));
  const { orderId, variantId } = await stripePaidOrder(t);
  const { c, csrf } = await loggedIn(t);
  assert.match(await c.page(`/admin/orders/${orderId}`), /Stripe gives the whole payment/);

  assert.equal((await c.post(`/admin/orders/${orderId}/cancel`, { _csrf: csrf, email: "1" })).status, 303);
  const refundCalls = calls.filter((x) => x.url.endsWith("/v1/refunds"));
  assert.equal(refundCalls.length, 1);
  const call = refundCalls[0]!;
  assert.equal(call.method, "POST");
  assert.equal(call.headers["idempotency-key"], undefined, "a fixed key would repeat a failure for 24 hours");
  const body = new URLSearchParams(call.body);
  assert.equal(body.get("payment_intent"), "pi_1");
  assert.equal(body.get("amount"), null, "no amount: Stripe gives back all that is left");
  assert.match(body.get("metadata[order_number]")!, /^KB-/);

  const o = getOrder(t.db, orderId)!;
  assert.equal(o.status, "cancelled");
  assert.equal(o.refundRef, "re_1");
  assert.equal(stockOf(t.db, variantId), 5);
});

test("Stripe: a refused refund changes nothing and says why", async () => {
  const { t } = stripeStore(() => ({
    status: 400,
    json: { error: { message: "Your Stripe balance is too low for this refund.", code: "balance_insufficient" } },
  }));
  const { orderId, variantId } = await stripePaidOrder(t);
  await flushOutbox(t.deps);
  t.mail.sent.length = 0;
  const { c } = await loggedIn(t);
  const page = await c.page(`/admin/orders/${orderId}`);
  const res = await c.post(`/admin/orders/${orderId}/cancel`, { _csrf: hiddenField(page, "_csrf"), email: "1" });
  assert.equal(res.status, 502);
  const text = await res.text();
  assert.match(text, /The order did not change\. Stripe did not give the money back: Your Stripe balance is too low/);
  assert.match(text, /Cancel and refund/, "the button is still there to try again");
  assert.equal(getOrder(t.db, orderId)!.status, "paid");
  assert.equal(stockOf(t.db, variantId), 4);
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 0);
});

test("Stripe: a payment refunded by hand in the dashboard still cancels the order", async () => {
  const { t, calls } = stripeStore((call) =>
    call.method === "POST"
      ? { status: 400, json: { error: { message: "Charge ch_1 has already been refunded.", code: "charge_already_refunded" } } }
      : {
          json: {
            data: [
              { id: "re_2", amount: 490, currency: "eur", status: "succeeded" },
              { id: "re_bad", amount: 3490, currency: "eur", status: "failed" },
              { id: "re_1", amount: 3000, currency: "eur", status: "succeeded" },
            ],
          },
        },
  );
  const { orderId, variantId } = await stripePaidOrder(t);
  const { c, csrf } = await loggedIn(t);
  assert.equal((await c.post(`/admin/orders/${orderId}/cancel`, { _csrf: csrf })).status, 303);
  const list = calls.find((x) => x.method === "GET" && x.url.includes("/v1/refunds?"))!;
  assert.equal(new URL(list.url).searchParams.get("payment_intent"), "pi_1");

  const o = getOrder(t.db, orderId)!;
  assert.equal(o.status, "cancelled");
  assert.equal(o.refundRef, "re_2");
  assert.equal(o.refundedCents, 3490, "the failed refund does not count");
  assert.match(o.adminNote, /already refunded before/);
  assert.equal(stockOf(t.db, variantId), 5);
});

test("Stripe: a refund that is still pending is noted; a failed one is an error", async () => {
  const pending = stripeStore(() => ({ json: { id: "re_1", amount: 3490, currency: "eur", status: "pending" } }));
  const a = await stripePaidOrder(pending.t);
  const admin = await loggedIn(pending.t);
  await admin.c.post(`/admin/orders/${a.orderId}/cancel`, { _csrf: admin.csrf });
  const o = getOrder(pending.t.db, a.orderId)!;
  assert.equal(o.status, "cancelled");
  assert.match(o.adminNote, /Refund status at Stripe: pending/);

  const failed = new StripeProvider(
    "sk_test_x",
    (async (url: string | URL | Request) =>
      new Response(
        JSON.stringify(
          String(url).includes("/refunds")
            ? { id: "re_1", amount: 3490, currency: "eur", status: "failed" }
            : { id: "cs_1", payment_intent: { id: "pi_1", status: "succeeded" } },
        ),
      )) as typeof fetch,
  );
  await assert.rejects(failed.refund("cs_1", { orderId: 1, orderNumber: "KB-1001", totalCents: 3490 }), /re_1 is failed/);
});
