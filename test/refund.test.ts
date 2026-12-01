import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, hiddenField, loggedIn, makeTestApp, sendStripeEvent, stockOf } from "./helpers.ts";
import { getOrder, markShipped } from "../src/orders.ts";
import { flushOutbox } from "../src/email/outbox.ts";
import { applyPaymentStatus } from "../src/payments/sync.ts";
import { refundFailure, StripeProvider, type StripeEvent } from "../src/payments/stripe.ts";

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
  markShipped(t.db, shipped.orderId, { now: t.deps.clock() });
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

const WEBHOOK_SECRET = "whsec_x";

/**
 * A store on a pretend Stripe API. Checkout and the session work as usual;
 * `refunds` answers the calls to /v1/refunds.
 */
function stripeStore(refunds: (call: Call) => Reply, env: Record<string, string> = {}) {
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
    env: { PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET, ...env },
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

// ---- A refund that fails later ----

/** Stripe's Refund object, as a refund.* webhook event carries it. */
function refundObject(r: { id: string; status: string; failure_reason?: string | null; orderId?: number }) {
  return {
    id: r.id,
    object: "refund",
    amount: 3490,
    currency: "eur",
    status: r.status,
    failure_reason: r.failure_reason ?? null,
    payment_intent: "pi_1",
    metadata: r.orderId ? { order_id: String(r.orderId), order_number: `KB-${1000 + r.orderId}` } : {},
  };
}

/** A paid Stripe order that the back office cancelled. Stripe took the refund re_1 as pending. */
async function pendingRefund() {
  const { t } = stripeStore(() => ({ json: { id: "re_1", amount: 3490, currency: "eur", status: "pending" } }));
  const o = await stripePaidOrder(t);
  const admin = await loggedIn(t);
  await admin.c.post(`/admin/orders/${o.orderId}/cancel`, { _csrf: admin.csrf, email: "1" });
  assert.equal(getOrder(t.db, o.orderId)!.refundRef, "re_1");
  await flushOutbox(t.deps);
  t.mail.sent.length = 0;
  return { t, admin: admin.c, ...o };
}

test("Stripe: a refund that fails later is noted on the order, and the shop gets an email", async () => {
  const { t, admin, orderId, token, variantId, shopper } = await pendingRefund();
  const failed = refundObject({ id: "re_1", status: "failed", failure_reason: "expired_or_canceled_card", orderId });
  assert.equal((await sendStripeEvent(t, WEBHOOK_SECRET, "refund.failed", failed)).status, 200);

  const o = getOrder(t.db, orderId)!;
  assert.equal(o.status, "cancelled", "the order stays cancelled");
  assert.ok(o.refundFailedAt);
  assert.match(o.adminNote, /Refund re_1 failed: Stripe could not give .*34[.,]90 back: the card has expired or was closed\./);
  assert.match(o.adminNote, /Pay it back another way, for example by bank transfer/);
  assert.equal(stockOf(t.db, variantId), 5, "the stock stays back");

  // No SHOP_NOTIFY_EMAIL: the back office login gets the email.
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);
  const mail = t.mail.sent[0]!;
  assert.equal(mail.to.toLowerCase(), "mia@kettlebird.test");
  assert.match(mail.subject, /^Refund failed: order KB-\d+ \(.*34[.,]90\)$/);
  assert.match(mail.text, /Stripe could not give the money for order KB-\d+ back to Ada Brew \(ada@example\.com\)/);
  assert.match(mail.text, /Refund {2}re_1/);
  assert.match(mail.text, /bank transfer/);
  assert.ok(mail.text.includes(`/admin/orders/${orderId}\n`));

  // Stripe sends the same news again, and in another event: nothing more happens.
  await sendStripeEvent(t, WEBHOOK_SECRET, "refund.failed", failed);
  await sendStripeEvent(t, WEBHOOK_SECRET, "refund.updated", failed);
  const again = getOrder(t.db, orderId)!;
  assert.equal(again.adminNote.split("Refund re_1 failed").length - 1, 1);
  assert.equal(again.refundFailedAt, o.refundFailedAt);
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);

  const detail = await admin.page(`/admin/orders/${orderId}`);
  assert.match(detail, /<dt>Refund failed<\/dt><dd>.*34[.,]90 did not go back/);
  assert.doesNotMatch(detail, /<dt>Refunded<\/dt>/);
  assert.match(detail, /the card has expired or was closed/);
  assert.match(await admin.page("/admin?status=cancelled"), /refund failed/);
  const customer = await shopper.page(`/order/${token}`);
  assert.match(customer, /We could not send the money back/);
  assert.doesNotMatch(customer, /We sent/);
});

test("Stripe: a failed refund that is not the order's own refund adds a note only", async () => {
  const { t, orderId } = await pendingRefund();
  const old = refundObject({ id: "re_old", status: "failed", failure_reason: "lost_or_stolen_card", orderId });
  await sendStripeEvent(t, WEBHOOK_SECRET, "refund.failed", old);
  const o = getOrder(t.db, orderId)!;
  assert.equal(o.refundFailedAt, null, "re_1, the order's own refund, did not fail");
  assert.match(o.adminNote, /Refund re_old failed: .*the card was reported lost or stolen/);
});

test("Stripe: a failed refund that the store does not know still reaches the shop", async () => {
  const { t } = stripeStore(() => ({ json: {} }), { SHOP_NOTIFY_EMAIL: "orders@kettlebird.test" });
  await loggedIn(t);
  const byHand = refundObject({ id: "re_hand", status: "failed", failure_reason: "charge_for_pending_refund_disputed" });
  assert.equal((await sendStripeEvent(t, WEBHOOK_SECRET, "refund.failed", byHand)).status, 200);
  assert.equal((await sendStripeEvent(t, WEBHOOK_SECRET, "refund.failed", byHand)).status, 200);
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1, "once, and only to SHOP_NOTIFY_EMAIL");
  const mail = t.mail.sent[0]!;
  assert.equal(mail.to, "orders@kettlebird.test");
  assert.match(mail.subject, /^Refund failed: re_hand /);
  assert.match(mail.text, /a payment that the store does not know/);
  assert.match(mail.text, /the customer disputed the payment/);
  assert.match(mail.text, /Do not pay the customer back another way/);
});

test("refundFailure reads only refunds that failed or were cancelled", () => {
  const event = (type: string, object: Record<string, unknown>) => ({ id: "evt_1", type, data: { object } }) as unknown as StripeEvent;
  assert.equal(refundFailure(event("refund.updated", refundObject({ id: "re_1", status: "succeeded" }))), null);
  assert.equal(refundFailure(event("refund.updated", refundObject({ id: "re_1", status: "pending" }))), null);
  assert.equal(refundFailure(event("checkout.session.completed", { id: "cs_1", status: "failed" })), null);
  assert.deepEqual(refundFailure(event("charge.refund.updated", refundObject({ id: "re_2", status: "failed", orderId: 7 }))), {
    ref: "re_2",
    amountCents: 3490,
    currency: "EUR",
    reason: "unknown",
    orderId: 7,
  });
  const cancelled = refundFailure(
    event("refund.updated", { ...refundObject({ id: "re_3", status: "canceled" }), metadata: { order_id: "x" } }),
  );
  assert.equal(cancelled?.reason, "canceled");
  assert.equal(cancelled?.orderId, null);
});
