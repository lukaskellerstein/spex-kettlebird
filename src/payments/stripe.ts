// Stripe Checkout, spoken directly over HTTPS. No Stripe library needed.
// Stripe hosts the payment page, so card numbers never touch our server.
// Docs: https://docs.stripe.com/payments/checkout

import { createHmac, timingSafeEqual } from "node:crypto";
import type { CheckoutRequest, CheckoutResult, PaymentProvider, PaymentStatus } from "./types.ts";

const API = "https://api.stripe.com/v1";

type FetchFn = typeof fetch;

export type StripeSession = {
  id: string;
  url?: string | null;
  status: "open" | "complete" | "expired" | null;
  payment_status: "paid" | "unpaid" | "no_payment_required";
  amount_total: number | null;
  currency: string | null;
  client_reference_id?: string | null;
  metadata?: Record<string, string> | null;
  payment_intent?: string | { id: string; status: string } | null;
};

export class StripeError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Stripe wants nested form fields: line_items[0][price_data][currency]=eur */
export function encodeForm(params: Record<string, unknown>, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [key, value] of Object.entries(params)) {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      value.forEach((v, i) => {
        if (typeof v === "object" && v !== null) encodeForm(v as Record<string, unknown>, `${name}[${i}]`, out);
        else out.append(`${name}[${i}]`, String(v));
      });
    } else if (typeof value === "object") {
      encodeForm(value as Record<string, unknown>, name, out);
    } else {
      out.append(name, String(value));
    }
  }
  return out;
}

export class StripeProvider implements PaymentProvider {
  readonly name = "stripe" as const;
  private readonly secretKey: string;
  private readonly fetchFn: FetchFn;

  constructor(secretKey: string, fetchFn: FetchFn = globalThis.fetch) {
    this.secretKey = secretKey;
    this.fetchFn = fetchFn;
  }

  private async call<T>(method: "GET" | "POST", path: string, params?: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
    const headers: Record<string, string> = { authorization: `Bearer ${this.secretKey}` };
    let url = `${API}${path}`;
    let body: string | undefined;
    if (method === "POST") {
      headers["content-type"] = "application/x-www-form-urlencoded";
      body = params ? encodeForm(params).toString() : "";
      if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
    } else if (params) {
      url += `?${encodeForm(params).toString()}`;
    }
    const res = await this.fetchFn(url, { method, headers, body, signal: AbortSignal.timeout(20_000) });
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!res.ok) throw new StripeError(res.status, json.error?.message ?? `Stripe answered ${res.status}`);
    return json as T;
  }

  async createCheckout(req: CheckoutRequest): Promise<CheckoutResult> {
    const currency = req.currency.toLowerCase();
    const session = await this.call<StripeSession>(
      "POST",
      "/checkout/sessions",
      {
        mode: "payment",
        success_url: req.successUrl,
        cancel_url: req.cancelUrl,
        customer_email: req.email,
        client_reference_id: String(req.orderId),
        metadata: { order_id: String(req.orderId), order_number: req.orderNumber },
        expires_at: Math.floor(req.expiresAt.getTime() / 1000),
        line_items: req.lines.map((l) => ({
          quantity: l.quantity,
          price_data: { currency, unit_amount: l.unitPriceCents, product_data: { name: l.name } },
        })),
        shipping_options: [
          {
            shipping_rate_data: {
              type: "fixed_amount",
              display_name: req.shippingCents === 0 ? "Free shipping" : "Shipping",
              fixed_amount: { amount: req.shippingCents, currency },
            },
          },
        ],
      },
      // If this request is sent twice, Stripe still makes only one payment page.
      `kettlebird-order-${req.orderId}-${req.expiresAt.getTime()}`,
    );
    if (!session.url) throw new StripeError(500, "Stripe did not return a payment page URL");
    return { ref: session.id, url: session.url };
  }

  async getStatus(ref: string): Promise<PaymentStatus> {
    const session = await this.call<StripeSession>("GET", `/checkout/sessions/${encodeURIComponent(ref)}`, {
      expand: ["payment_intent"],
    });
    return sessionStatus(session);
  }

  async cancel(ref: string): Promise<void> {
    try {
      await this.call("POST", `/checkout/sessions/${encodeURIComponent(ref)}/expire`);
    } catch (err) {
      // Stripe refuses to expire a session that is already finished or expired. That is fine.
      if (!(err instanceof StripeError && err.status === 400)) throw err;
    }
  }
}

export function sessionStatus(s: StripeSession): PaymentStatus {
  const money = { amountCents: s.amount_total ?? undefined, currency: s.currency ?? undefined };
  if (s.status === "expired") return { state: "expired" };
  if (s.status === "open" || s.status === null) return { state: "open" };
  // status === "complete"
  if (s.payment_status === "paid" || s.payment_status === "no_payment_required") return { state: "paid", ...money };
  const pi = typeof s.payment_intent === "object" && s.payment_intent ? s.payment_intent.status : null;
  if (pi === "requires_payment_method" || pi === "canceled") return { state: "failed" };
  return { state: "processing" };
}

// ---- Webhooks ----

export type StripeEvent = { id: string; type: string; data: { object: StripeSession } };

/**
 * Check the Stripe-Signature header: t=<time>,v1=<hmac>.
 * Returns the event, or null if the signature is wrong or too old.
 */
export function verifyWebhook(
  payload: Buffer,
  header: string | null,
  secret: string,
  now: Date,
  toleranceSeconds = 300,
): StripeEvent | null {
  if (!header) return null;
  let timestamp = "";
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2);
    if (k === "t" && v) timestamp = v;
    if (k === "v1" && v) signatures.push(v);
  }
  if (!/^\d+$/.test(timestamp) || signatures.length === 0) return null;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > toleranceSeconds) return null;
  const expected = createHmac("sha256", secret)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`), payload]))
    .digest();
  const ok = signatures.some((sig) => {
    const given = Buffer.from(sig, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!ok) return null;
  try {
    return JSON.parse(payload.toString("utf8")) as StripeEvent;
  } catch {
    return null;
  }
}

/** What a webhook event means for the order. null = we do not care about this event. */
export function eventStatus(event: StripeEvent): PaymentStatus | null {
  const s = event.data.object;
  const money = { amountCents: s.amount_total ?? undefined, currency: s.currency ?? undefined };
  switch (event.type) {
    case "checkout.session.completed":
      return s.payment_status === "unpaid" ? { state: "processing" } : { state: "paid", ...money };
    case "checkout.session.async_payment_succeeded":
      return { state: "paid", ...money };
    case "checkout.session.async_payment_failed":
      return { state: "failed" };
    case "checkout.session.expired":
      return { state: "expired" };
    default:
      return null;
  }
}
