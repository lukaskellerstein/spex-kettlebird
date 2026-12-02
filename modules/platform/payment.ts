import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Payment sits behind one adapter (AD-6). Customers pay on the provider's hosted page; we only ever
 * see ids and amounts. Stripe Checkout in production, a fake provider for dev and tests.
 */

export type ProviderEvent =
  | { kind: "paid"; sessionId: string; checkoutId: string; amountCents: number }
  | { kind: "expired"; sessionId: string; checkoutId: string }
  | { kind: "ignored" };

export interface SessionInput {
  checkoutId: string;
  lines: { name: string; unitCents: number; quantity: number }[];
  shippingCents: number;
  currency: string;
  email: string;
  expiresAt: Date;
  successUrl: string;
  cancelUrl: string;
}

export interface PaymentProvider {
  name: "stripe" | "fake";
  createSession(input: SessionInput): Promise<{ id: string; url: string }>;
  /** Returns the event, or null when the signature is missing or wrong. Never trust an unverified body. */
  verifyWebhook(rawBody: string, signature: string | null): ProviderEvent | null;
  /** Completed payments the provider knows about, for the daily reconciliation (AD-8). */
  listPaid(since: Date): Promise<{ sessionId: string; checkoutId: string; amountCents: number }[]>;
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// ---------- Stripe ----------

const STRIPE_API_VERSION = process.env.STRIPE_API_VERSION ?? "2025-09-30.clover";

export function verifyStripeSignature(raw: string, header: string | null, secret: string, now = Date.now()): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const t = parts.t;
  const v1 = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !v1.length) return false;
  if (Math.abs(now / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return v1.some((s) => safeEqual(s, expected));
}

export function parseStripeEvent(raw: string): ProviderEvent {
  const e = JSON.parse(raw);
  const o = e?.data?.object;
  if (e?.type === "checkout.session.completed" && o?.payment_status === "paid" && o?.client_reference_id) {
    return { kind: "paid", sessionId: String(o.id), checkoutId: String(o.client_reference_id), amountCents: Number(o.amount_total) };
  }
  if (e?.type === "checkout.session.expired" && o?.client_reference_id) {
    return { kind: "expired", sessionId: String(o.id), checkoutId: String(o.client_reference_id) };
  }
  return { kind: "ignored" };
}

function stripeProvider(key: string, webhookSecret: string): PaymentProvider {
  const call = async (path: string, init?: RequestInit) => {
    const res = await fetch(`https://api.stripe.com${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${key}`, "Stripe-Version": STRIPE_API_VERSION, ...(init?.headers ?? {}) },
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`payment provider error ${res.status}: ${body?.error?.message ?? "unknown"}`);
    return body;
  };
  return {
    name: "stripe",
    async createSession(i) {
      const f = new URLSearchParams();
      f.set("mode", "payment");
      f.set("success_url", i.successUrl);
      f.set("cancel_url", i.cancelUrl);
      f.set("customer_email", i.email);
      f.set("client_reference_id", i.checkoutId);
      f.set("metadata[checkout_id]", i.checkoutId);
      f.set("expires_at", String(Math.floor(i.expiresAt.getTime() / 1000)));
      const items = [...i.lines.map((l) => ({ name: l.name, unitCents: l.unitCents, quantity: l.quantity }))];
      if (i.shippingCents > 0) items.push({ name: "Shipping", unitCents: i.shippingCents, quantity: 1 });
      items.forEach((l, n) => {
        f.set(`line_items[${n}][quantity]`, String(l.quantity));
        f.set(`line_items[${n}][price_data][currency]`, i.currency.toLowerCase());
        f.set(`line_items[${n}][price_data][unit_amount]`, String(l.unitCents));
        f.set(`line_items[${n}][price_data][product_data][name]`, l.name);
      });
      const s = await call("/v1/checkout/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: f.toString(),
      });
      return { id: s.id, url: s.url };
    },
    verifyWebhook(raw, sig) {
      if (!verifyStripeSignature(raw, sig, webhookSecret)) return null;
      try {
        return parseStripeEvent(raw);
      } catch {
        return null;
      }
    },
    async listPaid(since) {
      const out: { sessionId: string; checkoutId: string; amountCents: number }[] = [];
      let after = "";
      for (let page = 0; page < 20; page++) {
        const q = `/v1/checkout/sessions?limit=100&created[gte]=${Math.floor(since.getTime() / 1000)}${after ? `&starting_after=${after}` : ""}`;
        const r = await call(q);
        for (const s of r.data) {
          if (s.status === "complete" && s.payment_status === "paid" && s.client_reference_id) {
            out.push({ sessionId: s.id, checkoutId: s.client_reference_id, amountCents: s.amount_total });
          }
        }
        if (!r.has_more) break;
        after = r.data[r.data.length - 1].id;
      }
      return out;
    },
  };
}

// ---------- Fake (dev and tests only) ----------

const FAKE_SECRET = "fake-provider-secret";

export const fakePaid: { sessionId: string; checkoutId: string; amountCents: number; at: Date }[] = [];
export const fakeSessions: { id: string; input: SessionInput }[] = [];

export const signFake = (raw: string) => createHmac("sha256", FAKE_SECRET).update(raw).digest("hex");

export const fakeProvider: PaymentProvider = {
  name: "fake",
  async createSession(input) {
    const id = `fake_${input.checkoutId}`;
    fakeSessions.push({ id, input });
    return { id, url: `/pay/fake/${input.checkoutId}` };
  },
  verifyWebhook(raw, sig) {
    if (!sig || !safeEqual(sig, signFake(raw))) return null;
    try {
      return JSON.parse(raw) as ProviderEvent;
    } catch {
      return null;
    }
  },
  async listPaid(since) {
    return fakePaid.filter((p) => p.at >= since);
  },
};

export function getPaymentProvider(): PaymentProvider {
  const key = process.env.STRIPE_SECRET_KEY;
  if (key) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is required with STRIPE_SECRET_KEY");
    return stripeProvider(key, secret);
  }
  if (process.env.NODE_ENV === "production") throw new Error("STRIPE_SECRET_KEY is required in production");
  return fakeProvider;
}
