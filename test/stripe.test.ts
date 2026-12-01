import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { addProduct, makeTestApp, stockOf } from "./helpers.ts";
import { encodeForm, sessionStatus, StripeProvider, verifyWebhook } from "../src/payments/stripe.ts";
import { getOrder } from "../src/orders.ts";
import { flushOutbox } from "../src/email/outbox.ts";
import { expireOrders } from "../src/jobs.ts";

const SECRET = "whsec_test_secret";

type Call = { url: string; method: string; headers: Record<string, string>; body: string };

/** A pretend Stripe API. `reply` decides the answer for each call. */
function fakeStripe(reply: (call: Call) => { status?: number; json: unknown }) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      url: String(url),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: String(init?.body ?? ""),
    };
    calls.push(call);
    const r = reply(call);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { calls, fetchFn };
}

function sign(payload: string, at: Date, secret = SECRET): string {
  const t = Math.floor(at.getTime() / 1000);
  const sig = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  return `t=${t},v1=${sig}`;
}

test("encodeForm builds Stripe's nested fields", () => {
  const f = encodeForm({ a: 1, b: { c: "x" }, items: [{ q: 2, p: { n: "Tea" } }], tags: ["u", "v"], skip: undefined });
  assert.equal(
    decodeURIComponent(f.toString()),
    "a=1&b[c]=x&items[0][q]=2&items[0][p][n]=Tea&tags[0]=u&tags[1]=v",
  );
});

test("createCheckout sends the order to Stripe", async () => {
  const s = fakeStripe(() => ({ json: { id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" } }));
  const p = new StripeProvider("sk_test_x", s.fetchFn);
  const res = await p.createCheckout({
    orderId: 7,
    orderNumber: "KB-1007",
    email: "ada@example.com",
    lines: [{ name: "Sencha, 100 g", unitPriceCents: 850, quantity: 2 }],
    shippingCents: 490,
    totalCents: 2190,
    currency: "EUR",
    successUrl: "https://shop/ok",
    cancelUrl: "https://shop/cancel",
    expiresAt: new Date("2026-12-01T11:00:00Z"),
  });
  assert.deepEqual(res, { ref: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" });
  const call = s.calls[0]!;
  assert.equal(call.url, "https://api.stripe.com/v1/checkout/sessions");
  assert.equal(call.method, "POST");
  assert.equal(call.headers.authorization, "Bearer sk_test_x");
  assert.ok(call.headers["idempotency-key"]);
  const body = new URLSearchParams(call.body);
  assert.equal(body.get("mode"), "payment");
  assert.equal(body.get("customer_email"), "ada@example.com");
  assert.equal(body.get("metadata[order_id]"), "7");
  assert.equal(body.get("expires_at"), String(Date.parse("2026-12-01T11:00:00Z") / 1000));
  assert.equal(body.get("line_items[0][price_data][currency]"), "eur");
  assert.equal(body.get("line_items[0][price_data][unit_amount]"), "850");
  assert.equal(body.get("line_items[0][price_data][product_data][name]"), "Sencha, 100 g");
  assert.equal(body.get("line_items[0][quantity]"), "2");
  assert.equal(body.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"), "490");
});

test("Stripe errors become exceptions; cancel ignores an already finished session", async () => {
  const s = fakeStripe((c) =>
    c.url.endsWith("/expire")
      ? { status: 400, json: { error: { message: "Only open sessions can be expired" } } }
      : { status: 401, json: { error: { message: "Invalid API Key" } } },
  );
  const p = new StripeProvider("sk_bad", s.fetchFn);
  await assert.rejects(p.getStatus("cs_1"), /Invalid API Key/);
  await p.cancel("cs_1"); // no throw
});

test("session status maps to our payment states", () => {
  const base = { id: "cs", amount_total: 1000, currency: "eur" };
  assert.equal(sessionStatus({ ...base, status: "open", payment_status: "unpaid" }).state, "open");
  assert.equal(sessionStatus({ ...base, status: "expired", payment_status: "unpaid" }).state, "expired");
  assert.deepEqual(sessionStatus({ ...base, status: "complete", payment_status: "paid" }), {
    state: "paid",
    amountCents: 1000,
    currency: "eur",
  });
  assert.equal(
    sessionStatus({ ...base, status: "complete", payment_status: "unpaid", payment_intent: { id: "pi", status: "processing" } }).state,
    "processing",
  );
  assert.equal(
    sessionStatus({
      ...base,
      status: "complete",
      payment_status: "unpaid",
      payment_intent: { id: "pi", status: "requires_payment_method" },
    }).state,
    "failed",
  );
});

test("webhook signature: good, wrong, and too old", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  const payload = JSON.stringify({ id: "evt_1", type: "x", data: { object: {} } });
  assert.ok(verifyWebhook(Buffer.from(payload), sign(payload, now), SECRET, now));
  assert.equal(verifyWebhook(Buffer.from(payload), sign(payload, now, "other"), SECRET, now), null);
  assert.equal(verifyWebhook(Buffer.from(payload + " "), sign(payload, now), SECRET, now), null);
  assert.equal(verifyWebhook(Buffer.from(payload), sign(payload, new Date(now.getTime() - 10 * 60_000)), SECRET, now), null);
  assert.equal(verifyWebhook(Buffer.from(payload), null, SECRET, now), null);
});

function stripeApp() {
  const sessions = new Map<string, Record<string, unknown>>();
  let n = 0;
  const s = fakeStripe((call) => {
    if (call.method === "POST" && call.url.endsWith("/checkout/sessions")) {
      const id = `cs_test_${++n}`;
      const body = new URLSearchParams(call.body);
      sessions.set(id, { id, status: "open", payment_status: "unpaid", amount_total: null, currency: "eur", metadata: { order_id: body.get("metadata[order_id]") } });
      return { json: { id, url: `https://checkout.stripe.com/c/pay/${id}` } };
    }
    const m = /checkout\/sessions\/([^/?]+)(\/expire)?/.exec(call.url);
    const sess = m ? sessions.get(m[1]!) : undefined;
    if (!sess) return { status: 404, json: { error: { message: "No such session" } } };
    if (m![2]) {
      if (sess.status !== "open") return { status: 400, json: { error: { message: "not open" } } };
      sess.status = "expired";
    }
    return { json: sess };
  });
  const provider = new StripeProvider("sk_test_x", s.fetchFn);
  const t = makeTestApp({
    env: { PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: SECRET },
    payments: provider,
  });
  return { t, sessions, calls: s.calls };
}

async function startOrder(t: ReturnType<typeof makeTestApp>, priceCents = 3000) {
  const pot = addProduct(t.db, { name: "Teapot", priceCents, stock: 2 });
  const c = t.client();
  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  const res = await c.post("/checkout", {
    name: "Ada",
    email: "ada@example.com",
    addressLine1: "1 Leaf Lane",
    postalCode: "123",
    city: "Teaton",
  });
  assert.equal(res.status, 303);
  const sessionId = res.headers.get("location")!.split("/pay/")[1]!;
  const order = t.db.prepare("SELECT id FROM orders WHERE payment_ref = ?").get(sessionId) as { id: number };
  return { c, pot, sessionId, orderId: order.id };
}

async function sendEvent(t: ReturnType<typeof makeTestApp>, type: string, object: Record<string, unknown>, signature?: string) {
  const payload = JSON.stringify({ id: `evt_${Math.random()}`, type, data: { object } });
  return t.app.handle(
    new Request("http://shop.test/webhooks/stripe", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signature ?? sign(payload, t.deps.clock()) },
      body: payload,
    }),
  );
}

test("stripe webhook marks the order paid once, and sends one email", async () => {
  const { t } = stripeApp();
  const { sessionId, orderId } = await startOrder(t);
  const paid = { id: sessionId, status: "complete", payment_status: "paid", amount_total: 3490, currency: "eur" };
  assert.equal((await sendEvent(t, "checkout.session.completed", paid)).status, 200);
  assert.equal((await sendEvent(t, "checkout.session.completed", paid)).status, 200);
  assert.equal(getOrder(t.db, orderId)!.status, "paid");
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);
});

test("stripe webhook with a bad signature is refused", async () => {
  const { t } = stripeApp();
  const { sessionId, orderId } = await startOrder(t);
  const res = await sendEvent(t, "checkout.session.completed", { id: sessionId, status: "complete", payment_status: "paid", amount_total: 3490, currency: "eur" }, "t=1,v1=00");
  assert.equal(res.status, 400);
  assert.equal(getOrder(t.db, orderId)!.status, "pending");
});

test("a wrong amount never marks the order paid", async () => {
  const { t } = stripeApp();
  const { sessionId, orderId } = await startOrder(t);
  await sendEvent(t, "checkout.session.completed", { id: sessionId, status: "complete", payment_status: "paid", amount_total: 1, currency: "eur" });
  const o = getOrder(t.db, orderId)!;
  assert.equal(o.status, "pending");
  assert.match(o.adminNote, /did not match/);
});

test("slow payment keeps the stock; a failed one gives it back", async () => {
  const { t } = stripeApp();
  const { sessionId, orderId, pot } = await startOrder(t);
  await sendEvent(t, "checkout.session.completed", { id: sessionId, status: "complete", payment_status: "unpaid", amount_total: 3490, currency: "eur" });
  t.advanceMinutes(120);
  await expireOrders(t.deps);
  assert.equal(getOrder(t.db, orderId)!.status, "pending", "a payment on its way does not expire");
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 1);
  await sendEvent(t, "checkout.session.async_payment_failed", { id: sessionId, status: "complete", payment_status: "unpaid", amount_total: 3490, currency: "eur" });
  assert.equal(getOrder(t.db, orderId)!.status, "cancelled");
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 2);
});

test("returning from Stripe checks the session even before the webhook", async () => {
  const { t, sessions } = stripeApp();
  const { c, sessionId, orderId } = await startOrder(t);
  Object.assign(sessions.get(sessionId)!, { status: "complete", payment_status: "paid", amount_total: 3490 });
  const token = (t.db.prepare("SELECT token FROM orders WHERE id = ?").get(orderId) as { token: string }).token;
  const page = await c.page(`/order/${token}?from=payment&session_id=${sessionId}`);
  assert.match(page, /Thank you!/);
  assert.equal(getOrder(t.db, orderId)!.status, "paid");
});

test("expiry job expires the Stripe session, then cancels the order", async () => {
  const { t, sessions } = stripeApp();
  const { sessionId, orderId, pot } = await startOrder(t);
  t.advanceMinutes(90);
  await expireOrders(t.deps);
  assert.equal(sessions.get(sessionId)!.status, "expired");
  assert.equal(getOrder(t.db, orderId)!.status, "cancelled");
  assert.equal(stockOf(t.db, pot.variantIds[0]!), 2);
});
