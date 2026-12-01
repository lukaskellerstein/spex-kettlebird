// Online payment. The store sends the customer to a payment page (Stripe
// Checkout in production), and the provider tells us when the money arrived.
// We never see or store card numbers.

import crypto from 'node:crypto';
import type { Config } from './config.ts';
import type { Order, OrderItem } from './orders.ts';
import { itemName } from './format.ts';

/** paid: money arrived. open: customer can still pay. processing: a slow
 *  payment method (bank debit) is on its way. expired: it can no longer be paid. */
export type PaymentState = 'paid' | 'open' | 'processing' | 'expired';

export interface PaymentProvider {
  readonly name: 'stripe' | 'fake';
  /** Creates a payment for the order. Returns where to send the customer. */
  start(order: Order, items: OrderItem[]): Promise<{ url: string; ref: string }>;
  check(ref: string): Promise<PaymentState>;
  /** Closes the payment so it cannot be paid any more. Returns 'paid' or
   *  'processing' if the customer paid already. */
  cancel(ref: string): Promise<'cancelled' | 'paid' | 'processing'>;
  /** Gives `amount` of a paid payment back to the customer. Returns the
   *  refund id. A second call with the same `key` gives back the same refund,
   *  so a double click never pays back twice. Throws if the refund failed. */
  refund(ref: string, amount: number, key: string): Promise<string>;
}

// ---- Fake payments, for local testing only ----

export interface FakeProvider extends PaymentProvider {
  /** Called by the test payment page. */
  setState(ref: string, state: PaymentState): void;
}

export function fakeProvider(): FakeProvider {
  const states = new Map<string, PaymentState>();
  return {
    name: 'fake',
    async start(order) {
      const ref = `fake_${order.token}`;
      states.set(ref, 'open');
      return { url: `/pay/test/${order.token}`, ref };
    },
    async check(ref) {
      return states.get(ref) ?? 'expired';
    },
    async cancel(ref) {
      if (states.get(ref) === 'paid') return 'paid';
      states.set(ref, 'expired');
      return 'cancelled';
    },
    async refund(ref) {
      return `${ref}_refund`;
    },
    setState(ref, state) {
      states.set(ref, state);
    },
  };
}

// ---- Stripe Checkout ----

type FetchFn = typeof fetch;

/** Stripe wants nested form fields: line_items[0][price_data][currency]=eur. */
export function stripeForm(obj: Record<string, unknown>, prefix = '', out = new URLSearchParams()): URLSearchParams {
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === 'object') stripeForm(value as Record<string, unknown>, name, out);
    else out.append(name, String(value));
  }
  return out;
}

export function stripeProvider(config: Config, fetchFn: FetchFn = fetch): PaymentProvider {
  async function call(method: 'GET' | 'POST', path: string, body?: URLSearchParams, idempotencyKey?: string) {
    const headers: Record<string, string> = { Authorization: `Bearer ${config.stripeSecretKey}` };
    if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const res = await fetchFn(`https://api.stripe.com/v1${path}`, {
      method,
      headers,
      body: body?.toString(),
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json()) as Record<string, any>;
    return { ok: res.ok, status: res.status, json };
  }

  function stateOf(session: Record<string, any>): PaymentState {
    if (session.status === 'expired') return 'expired';
    if (session.payment_status === 'paid') return 'paid';
    if (session.status === 'complete') return 'processing';
    return 'open';
  }

  return {
    name: 'stripe',
    async start(order, items) {
      const currency = order.currency.toLowerCase();
      const lineItems: Record<string, unknown>[] = items.map((i) => ({
        quantity: i.quantity,
        price_data: { currency, unit_amount: i.unit_price, product_data: { name: itemName(i.product_name, i.size_grams) } },
      }));
      if (order.shipping > 0) {
        lineItems.push({ quantity: 1, price_data: { currency, unit_amount: order.shipping, product_data: { name: 'Shipping' } } });
      }
      const body = stripeForm({
        mode: 'payment',
        customer_email: order.email,
        client_reference_id: String(order.id),
        metadata: { order_id: String(order.id) },
        line_items: Object.fromEntries(lineItems.map((l, i) => [String(i), l])),
        success_url: `${config.baseUrl}/order/${order.token}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${config.baseUrl}/checkout/cancelled/${order.token}`,
        // Stripe needs at least 30 minutes. After that the reserved stock goes back.
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      });
      const r = await call('POST', '/checkout/sessions', body, `order-${order.token}`);
      if (!r.ok) throw new Error(`Stripe ${r.status}: ${r.json?.error?.message ?? 'unknown error'}`);
      return { url: String(r.json.url), ref: String(r.json.id) };
    },
    async check(ref) {
      const r = await call('GET', `/checkout/sessions/${encodeURIComponent(ref)}`);
      if (!r.ok) throw new Error(`Stripe ${r.status}: ${r.json?.error?.message ?? 'unknown error'}`);
      return stateOf(r.json);
    },
    async cancel(ref) {
      const r = await call('POST', `/checkout/sessions/${encodeURIComponent(ref)}/expire`, new URLSearchParams());
      if (r.ok) return 'cancelled';
      // Stripe refuses to expire a session that is not open. Find out why.
      const state = await this.check(ref);
      if (state === 'paid' || state === 'processing') return state;
      if (state === 'expired') return 'cancelled';
      throw new Error(`Stripe ${r.status}: ${r.json?.error?.message ?? 'unknown error'}`);
    },
    async refund(ref, amount, key) {
      // A Checkout session holds the payment intent; the refund goes against that.
      const s = await call('GET', `/checkout/sessions/${encodeURIComponent(ref)}`);
      if (!s.ok) throw new Error(`Stripe ${s.status}: ${s.json?.error?.message ?? 'unknown error'}`);
      const paymentIntent = s.json.payment_intent;
      if (typeof paymentIntent !== 'string') throw new Error('Stripe has no payment for this order. Look it up in the Stripe dashboard.');
      const r = await call('POST', '/refunds', stripeForm({ payment_intent: paymentIntent, amount }), key);
      if (r.ok) {
        if (r.json.status === 'failed' || r.json.status === 'canceled') throw new Error(`Stripe: refund ${r.json.id} ${r.json.status}.`);
        return String(r.json.id);
      }
      // An earlier try refunded it, but we did not get to write that down
      // (the idempotency key lasts only 24 hours). Find that refund.
      if (r.json?.error?.code === 'charge_already_refunded') {
        const list = await call('GET', `/refunds?payment_intent=${encodeURIComponent(paymentIntent)}&limit=1`);
        const id = list.ok ? list.json?.data?.[0]?.id : undefined;
        if (typeof id === 'string') return id;
      }
      throw new Error(`Stripe ${r.status}: ${r.json?.error?.message ?? 'unknown error'}`);
    },
  };
}

/** Checks the Stripe-Signature header of a webhook call. */
export function verifyStripeSignature(
  payload: Buffer,
  header: string | undefined,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300,
): boolean {
  if (!header || !secret) return false;
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=', 2);
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) signatures.push(v);
  }
  if (!/^\d+$/.test(timestamp) || Math.abs(nowSec - Number(timestamp)) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(payload).digest();
  return signatures.some((s) => {
    const given = Buffer.from(s, 'hex');
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}
