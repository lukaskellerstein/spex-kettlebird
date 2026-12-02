import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { createEmbeddedDb, type Db } from "@/modules/platform/db";
import { createProduct, getAdminProduct } from "@/modules/catalog/catalog";
import { addToBasket, type BasketItem } from "@/modules/checkout/basket";
import {
  CheckoutError, cancelCheckout, expireOpenCheckouts, getCheckoutState, processProviderEvent, quote, startCheckout,
} from "@/modules/checkout/checkout";
import { shippingCents } from "@/modules/checkout/shipping";
import { fakeProvider, fakeSessions, parseStripeEvent, signFake, verifyStripeSignature } from "@/modules/platform/payment";
import { outbox } from "@/modules/platform/mail";
import { logged } from "@/modules/platform/log";

let db: Db;
const urls = { success: (id: string) => `/done?c=${id}`, cancel: (id: string) => `/cancel?c=${id}` };
const anna = { name: "Anna", email: "anna@example.com", addressLine: "Teastr. 1", postalCode: "10115", city: "Berlin", country: "de" };

async function product(name: string, price: number, stock: number) {
  const id = await createProduct(db, { kindId: "green", name, description: "", priceCents: price, stock });
  return (await getAdminProduct(db, id))!.variant_id;
}
const stockOf = async (variantId: string) => (await db.query<{ stock: number }>(`SELECT stock FROM variant WHERE id=$1`, [variantId])).rows[0].stock;
const heldOf = async (variantId: string) =>
  (await db.query<{ n: number }>(`SELECT COALESCE(SUM(quantity),0)::int n FROM reservation WHERE variant_id=$1 AND status='held'`, [variantId])).rows[0].n;
const orders = async () => (await db.query<{ id: string; total_cents: number; source: string }>(`SELECT id, total_cents, source FROM orders`)).rows;

/** Build the signed provider confirmation exactly as the webhook route would verify it. */
function confirmation(sessionId: string, checkoutId: string, amountCents: number) {
  const raw = JSON.stringify({ kind: "paid", sessionId, checkoutId, amountCents });
  return fakeProvider.verifyWebhook(raw, signFake(raw))!;
}

async function begin(items: BasketItem[], customer = anna) {
  const r = await startCheckout(db, fakeProvider, items, customer, urls);
  const session = (await db.query<{ provider_session_id: string; total_cents: number }>(
    `SELECT provider_session_id, total_cents FROM checkout WHERE id=$1`, [r.checkoutId])).rows[0];
  return { ...r, sessionId: session.provider_session_id, total: session.total_cents };
}

beforeEach(async () => {
  delete process.env.SHIPPING_CENTS;
  delete process.env.FREE_SHIPPING_FROM_CENTS;
  process.env.OWNER_EMAILS = "owner@example.com";
  outbox.length = 0;
  fakeSessions.length = 0;
  logged.length = 0;
  db = await createEmbeddedDb();
});

describe("guest checkout starts (criterion 1)", () => {
  it("holds stock for 30 minutes and sends the customer to the hosted page with a server-computed amount", async () => {
    const v = await product("Sencha", 1290, 5);
    const items = await addToBasket(db, [], v, 2);
    const r = await begin(items);
    expect(r.url).toBe(`/pay/fake/${r.checkoutId}`);
    expect(await heldOf(v)).toBe(2);
    const hold = (await db.query<{ mins: number }>(`SELECT extract(epoch FROM (expires_at - created_at))/60 AS mins FROM reservation`)).rows[0];
    expect(Math.round(hold.mins)).toBe(30);
    const sent = fakeSessions[0].input;
    expect(sent.lines).toEqual([{ name: "Sencha (100 g)", unitCents: 1290, quantity: 2 }]);
    expect(sent.shippingCents).toBe(500);
    expect(r.total).toBe(2 * 1290 + 500);
    expect(await orders()).toHaveLength(0); // no order before confirmation
    expect(logged.some((l) => l.event === "checkout_started")).toBe(true);
  });

  it("ignores any client-supplied price: the basket carries only ids and quantities", async () => {
    const v = await product("Sencha", 1290, 5);
    const forged = [{ v, q: 1, price: 1 }] as unknown as BasketItem[];
    expect((await begin(forged)).total).toBe(1290 + 500);
  });
});

describe("paid order from confirmation only (criteria 2-4)", () => {
  it("creates one paid web order and turns the hold into a sale", async () => {
    const v = await product("Sencha", 1290, 5);
    const r = await begin(await addToBasket(db, [], v, 2));
    const out = await processProviderEvent(db, confirmation(r.sessionId, r.checkoutId, r.total));
    expect(out.result).toBe("created");
    const [o] = await orders();
    expect(o.source).toBe("web");
    expect(o.total_cents).toBe(r.total);
    expect(await stockOf(v)).toBe(3);
    expect(await heldOf(v)).toBe(0);
    expect((await db.query(`SELECT 1 FROM order_line WHERE quantity = 2`)).rows).toHaveLength(1);
    expect((await getCheckoutState(db, r.checkoutId))!.orderNumber).toBe(1);
    expect(logged.some((l) => l.event === "checkout_paid")).toBe(true);
  });

  it("is a no-op when the same confirmation arrives again", async () => {
    const v = await product("Sencha", 1290, 5);
    const r = await begin(await addToBasket(db, [], v, 2));
    const ev = confirmation(r.sessionId, r.checkoutId, r.total);
    await processProviderEvent(db, ev);
    const again = await processProviderEvent(db, ev);
    expect(again.result).toBe("duplicate");
    expect(await orders()).toHaveLength(1);
    expect(await stockOf(v)).toBe(3);
  });

  it("rejects a forged or unsigned confirmation", () => {
    const raw = JSON.stringify({ kind: "paid", sessionId: "s", checkoutId: "c", amountCents: 1 });
    expect(fakeProvider.verifyWebhook(raw, "deadbeef")).toBeNull();
    expect(fakeProvider.verifyWebhook(raw, null)).toBeNull();
    expect(fakeProvider.verifyWebhook(raw + " ", signFake(raw))).toBeNull();
  });

  it("makes no order for an unknown checkout", async () => {
    const out = await processProviderEvent(db, confirmation("s", "00000000-0000-0000-0000-000000000000", 1));
    expect(out.result).toBe("unknown");
    expect(await orders()).toHaveLength(0);
  });

  it("flags instead of ordering when the paid amount differs from what we asked", async () => {
    const v = await product("Sencha", 1290, 5);
    const r = await begin(await addToBasket(db, [], v, 1));
    const out = await processProviderEvent(db, confirmation(r.sessionId, r.checkoutId, 1));
    expect(out.result).toBe("flagged");
    expect(await orders()).toHaveLength(0);
    expect(outbox.some((m) => m.to === "owner@example.com")).toBe(true);
  });
});

describe("Stripe signature (criterion 4)", () => {
  const secret = "whsec_test";
  const body = JSON.stringify({
    type: "checkout.session.completed",
    data: { object: { id: "cs_1", client_reference_id: "abc", amount_total: 1790, payment_status: "paid" } },
  });
  const sign = (t: number, b = body) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${b}`).digest("hex")}`;
  const now = 1_800_000_000_000;
  it("accepts a correct signature and parses the event", () => {
    expect(verifyStripeSignature(body, sign(now / 1000), secret, now)).toBe(true);
    expect(parseStripeEvent(body)).toEqual({ kind: "paid", sessionId: "cs_1", checkoutId: "abc", amountCents: 1790 });
  });
  it("rejects tampering, wrong secret, a missing header and stale timestamps", () => {
    expect(verifyStripeSignature(body + "x", sign(now / 1000), secret, now)).toBe(false);
    expect(verifyStripeSignature(body, sign(now / 1000), "other", now)).toBe(false);
    expect(verifyStripeSignature(body, null, secret, now)).toBe(false);
    expect(verifyStripeSignature(body, sign(now / 1000 - 3600), secret, now)).toBe(false);
  });
  it("ignores an unpaid completion and other event types", () => {
    const unpaid = body.replace('"paid"', '"unpaid"');
    expect(parseStripeEvent(unpaid)).toEqual({ kind: "ignored" });
    expect(parseStripeEvent(JSON.stringify({ type: "charge.refunded", data: { object: {} } }))).toEqual({ kind: "ignored" });
  });
});

describe("last unit (criterion 5)", () => {
  it("lets exactly one of two simultaneous checkouts win", async () => {
    const v = await product("Rare", 5000, 1);
    const items = await addToBasket(db, [], v, 1);
    const results = await Promise.allSettled([begin(items), begin(items, { ...anna, name: "Bea" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(CheckoutError);
    expect(lost.reason.message).toMatch(/no longer available/);
    expect(await heldOf(v)).toBe(1);
  });
  it("never sells more than the stock after both are paid", async () => {
    const v = await product("Rare", 5000, 1);
    const items = await addToBasket(db, [], v, 1);
    const first = await begin(items);
    await processProviderEvent(db, confirmation(first.sessionId, first.checkoutId, first.total));
    await expect(begin(items)).rejects.toThrow(CheckoutError);
    expect(await stockOf(v)).toBe(0);
  });
});

describe("abandoned or expired payment (criterion 6)", () => {
  it("releases the hold when the customer cancels", async () => {
    const v = await product("Sencha", 1290, 2);
    const r = await begin(await addToBasket(db, [], v, 2));
    expect(await cancelCheckout(db, r.checkoutId)).toBe(true);
    expect(await heldOf(v)).toBe(0);
    await begin(await addToBasket(db, [], v, 2)); // available again
  });
  it("releases the hold when the provider reports the session expired", async () => {
    const v = await product("Sencha", 1290, 2);
    const r = await begin(await addToBasket(db, [], v, 2));
    await processProviderEvent(db, { kind: "expired", sessionId: r.sessionId, checkoutId: r.checkoutId });
    expect(await heldOf(v)).toBe(0);
    expect((await getCheckoutState(db, r.checkoutId))!.status).toBe("expired");
  });
  it("closes checkouts whose 30 minutes have passed", async () => {
    const v = await product("Sencha", 1290, 2);
    const r = await begin(await addToBasket(db, [], v, 2));
    await db.query(`UPDATE checkout SET expires_at = now() - interval '1 minute' WHERE id = $1`, [r.checkoutId]);
    expect(await expireOpenCheckouts(db)).toBe(1);
    expect(await heldOf(v)).toBe(0);
    expect(logged.some((l) => l.event === "checkout_expired")).toBe(true);
  });
  it("cancelling after payment changes nothing", async () => {
    const v = await product("Sencha", 1290, 2);
    const r = await begin(await addToBasket(db, [], v, 1));
    await processProviderEvent(db, confirmation(r.sessionId, r.checkoutId, r.total));
    expect(await cancelCheckout(db, r.checkoutId)).toBe(false);
    expect(await orders()).toHaveLength(1);
  });
});

describe("domestic only (criterion 7)", () => {
  it("refuses a foreign address with a reason and holds nothing", async () => {
    const v = await product("Sencha", 1290, 2);
    await expect(begin(await addToBasket(db, [], v, 1), { ...anna, country: "FR" })).rejects.toThrow(/only ship within DE/);
    expect(await heldOf(v)).toBe(0);
  });
  it("refuses missing fields and bad email", async () => {
    const v = await product("Sencha", 1290, 2);
    const items = await addToBasket(db, [], v, 1);
    await expect(begin(items, { ...anna, city: " " })).rejects.toThrow(/every field/);
    await expect(begin(items, { ...anna, email: "nope" })).rejects.toThrow(/valid email/);
  });
  it("makes no order when a confirmation's stored address is abroad, and tells the owners", async () => {
    const v = await product("Sencha", 1290, 2);
    const r = await begin(await addToBasket(db, [], v, 1));
    await db.query(`UPDATE checkout SET country = 'FR' WHERE id = $1`, [r.checkoutId]);
    expect((await processProviderEvent(db, confirmation(r.sessionId, r.checkoutId, r.total))).result).toBe("flagged");
    expect(await orders()).toHaveLength(0);
    expect(await heldOf(v)).toBe(0);
    expect(outbox[0].to).toBe("owner@example.com");
  });
});

describe("shipping rule (criterion 8)", () => {
  it("adds the flat rate, waives it above the free-from value, and honours config", async () => {
    expect(shippingCents(100)).toBe(500);
    process.env.SHIPPING_CENTS = "390";
    expect(shippingCents(100)).toBe(390);
    process.env.FREE_SHIPPING_FROM_CENTS = "5000";
    expect(shippingCents(4999)).toBe(390);
    expect(shippingCents(5000)).toBe(0);
    const v = await product("Sencha", 3000, 5);
    const q = await quote(db, await addToBasket(db, [], v, 2));
    expect([q.shipping_cents, q.total_cents]).toEqual([0, 6000]);
  });
});

describe("no personal data in logs (constraint)", () => {
  it("logs only ids", async () => {
    const v = await product("Sencha", 1290, 5);
    const r = await begin(await addToBasket(db, [], v, 1));
    await processProviderEvent(db, confirmation(r.sessionId, r.checkoutId, r.total));
    const text = JSON.stringify(logged);
    for (const secret of ["Anna", "anna@example.com", "Teastr", "Berlin"]) expect(text).not.toContain(secret);
  });
});
