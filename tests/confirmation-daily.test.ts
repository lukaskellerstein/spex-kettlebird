import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmbeddedDb, type Db } from "@/modules/platform/db";
import { createProduct, getAdminProduct } from "@/modules/catalog/catalog";
import { addToBasket } from "@/modules/checkout/basket";
import { processProviderEvent, startCheckout } from "@/modules/checkout/checkout";
import { runDaily } from "@/jobs/daily";
import { fakePaid, fakeProvider, signFake } from "@/modules/platform/payment";
import { outbox } from "@/modules/platform/mail";
import { logged } from "@/modules/platform/log";

let db: Db;
const urls = { success: (id: string) => id, cancel: (id: string) => id };
const anna = { name: "Anna", email: "anna@example.com", addressLine: "Teastr. 1", postalCode: "10115", city: "Berlin", country: "DE" };

async function checkoutFor(qty = 2) {
  const id = await createProduct(db, { kindId: "green", name: "Sencha", description: "", priceCents: 1290, stock: 10 });
  const v = (await getAdminProduct(db, id))!.variant_id;
  const r = await startCheckout(db, fakeProvider, await addToBasket(db, [], v, qty), anna, urls);
  const c = (await db.query<{ provider_session_id: string; total_cents: number }>(`SELECT provider_session_id, total_cents FROM checkout WHERE id=$1`, [r.checkoutId])).rows[0];
  return { checkoutId: r.checkoutId, sessionId: c.provider_session_id, total: c.total_cents };
}
const paid = (sessionId: string, checkoutId: string, amountCents: number) => {
  const raw = JSON.stringify({ kind: "paid", sessionId, checkoutId, amountCents });
  return fakeProvider.verifyWebhook(raw, signFake(raw))!;
};
const orderRow = async () => (await db.query<{ confirmation_sent_at: string | null; confirmation_attempts: number; source: string }>(`SELECT confirmation_sent_at, confirmation_attempts, source FROM orders`)).rows;

beforeEach(async () => {
  process.env.OWNER_EMAILS = "owner@example.com";
  delete process.env.RESEND_API_KEY;
  outbox.length = 0;
  logged.length = 0;
  fakePaid.length = 0;
  db = await createEmbeddedDb();
});
afterEach(() => vi.restoreAllMocks());

describe("confirmation email (criteria 1-2)", () => {
  it("sends exactly one email to the customer after the order is saved", async () => {
    const c = await checkoutFor();
    await processProviderEvent(db, paid(c.sessionId, c.checkoutId, c.total));
    const mails = outbox.filter((m) => m.to === "anna@example.com");
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toContain("#1");
    for (const part of ["Order number: #1", "2 × Sencha", "Teastr. 1", "10115 Berlin", "25.80", "30.80", "Total"]) expect(mails[0].text).toContain(part);
    expect((await orderRow())[0].confirmation_sent_at).not.toBeNull();
    // a replayed confirmation does not send a second email
    await processProviderEvent(db, paid(c.sessionId, c.checkoutId, c.total));
    expect(outbox.filter((m) => m.to === "anna@example.com")).toHaveLength(1);
  });

  it("keeps the order when the mail service fails, records it, and the daily job retries once", async () => {
    process.env.RESEND_API_KEY = "re_test";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("down", { status: 503 }));
    const c = await checkoutFor();
    const out = await processProviderEvent(db, paid(c.sessionId, c.checkoutId, c.total));
    expect(out.result).toBe("created");
    let [o] = await orderRow();
    expect([o.confirmation_sent_at, o.confirmation_attempts]).toEqual([null, 1]);
    expect(logged.some((l) => l.event === "confirmation_failed")).toBe(true);

    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    const day = await runDaily(db, fakeProvider);
    expect(day.confirmationsSent).toBe(1);
    [o] = await orderRow();
    expect(o.confirmation_sent_at).not.toBeNull();
    const calls = fetchMock.mock.calls.length;
    await runDaily(db, fakeProvider); // nothing left to send
    expect(fetchMock.mock.calls.length).toBe(calls);
  });
});

describe("daily reconciliation and sweeps (criteria 3-4)", () => {
  it("creates the order for a payment the provider completed but we never heard about", async () => {
    const c = await checkoutFor();
    fakePaid.push({ sessionId: c.sessionId, checkoutId: c.checkoutId, amountCents: c.total, at: new Date() });
    expect((await db.query(`SELECT 1 FROM orders`)).rows).toHaveLength(0);
    const day = await runDaily(db, fakeProvider);
    expect(day.repaired).toBe(1);
    expect((await orderRow())).toHaveLength(1);
    expect(outbox.some((m) => m.to === "anna@example.com")).toBe(true);
    expect((await runDaily(db, fakeProvider)).repaired).toBe(0);
    expect((await orderRow())).toHaveLength(1);
  });

  it("emails the owners about a payment that matches no checkout", async () => {
    fakePaid.push({ sessionId: "fake_stranger", checkoutId: "00000000-0000-0000-0000-000000000000", amountCents: 100, at: new Date() });
    expect((await runDaily(db, fakeProvider)).unmatched).toBe(1);
    expect(outbox.find((m) => m.to === "owner@example.com")!.text).toContain("fake_stranger");
  });

  it("releases expired holds, and a second run changes nothing more", async () => {
    const c = await checkoutFor();
    await db.query(`UPDATE checkout SET expires_at = now() - interval '1 minute' WHERE id=$1`, [c.checkoutId]);
    expect((await runDaily(db, fakeProvider)).expired).toBe(1);
    expect((await db.query(`SELECT status FROM reservation`)).rows[0]).toEqual({ status: "released" });
    expect(await runDaily(db, fakeProvider)).toEqual({ expired: 0, repaired: 0, unmatched: 0, confirmationsSent: 0 });
  });
});

describe("OKR events (criterion 5)", () => {
  it("logs started, paid and expired with ids only, and marks the order as web", async () => {
    const a = await checkoutFor();
    await processProviderEvent(db, paid(a.sessionId, a.checkoutId, a.total));
    const b = await checkoutFor();
    await db.query(`UPDATE checkout SET expires_at = now() - interval '1 minute' WHERE id=$1`, [b.checkoutId]);
    await runDaily(db, fakeProvider);
    const names = logged.map((l) => l.event);
    expect(names.filter((n) => n === "checkout_started")).toHaveLength(2);
    expect(names).toContain("checkout_paid");
    expect(names).toContain("checkout_expired");
    expect((await orderRow())[0].source).toBe("web");
    const text = JSON.stringify(logged);
    for (const pii of ["Anna", "anna@example.com", "Teastr", "Berlin"]) expect(text).not.toContain(pii);
  });
});
