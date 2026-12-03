// Payment providers. "test" = fake pay page (no money). "stripe" = Stripe Checkout (hosted card page).
import crypto from 'node:crypto';
import { config } from './config.js';

const form = (obj, prefix = '') => {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v && typeof v === 'object') out.push(form(v, key)); else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`);
  }
  return out.filter(Boolean).join('&');
};
async function stripe(method, path, body) {
  const res = await fetch('https://api.stripe.com/v1' + path, {
    method, headers: { authorization: `Bearer ${config.stripeKey}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: body ? form(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error?.message || 'Payment provider error');
  return json;
}

export const providers = {
  test: {
    async start(order) { return { redirectUrl: `/pay/test/${order.public_id}` }; },
    async verify() { return null; }, // test payments are confirmed by the fake pay page itself
  },
  stripe: {
    async start(order, items) {
      const lines = items.map((i) => ({
        quantity: i.qty,
        price_data: { currency: config.currency, unit_amount: i.unit_cents,
          product_data: { name: i.name + (i.size_g ? ` ${i.size_g} g` : '') } },
      }));
      if (order.shipping_cents)
        lines.push({ quantity: 1, price_data: { currency: config.currency, unit_amount: order.shipping_cents, product_data: { name: 'Shipping' } } });
      const s = await stripe('POST', '/checkout/sessions', {
        mode: 'payment', customer_email: order.email, client_reference_id: order.public_id,
        success_url: `${config.baseUrl}/order/${order.public_id}?session={CHECKOUT_SESSION_ID}`,
        cancel_url: `${config.baseUrl}/order/${order.public_id}/cancel`,
        line_items: lines,
      });
      return { redirectUrl: s.url, ref: s.id };
    },
    /** Ask Stripe whether this session is paid. Returns the payment ref or null. */
    async verify(sessionId) {
      if (!/^cs_[\w]+$/.test(sessionId || '')) return null;
      const s = await stripe('GET', `/checkout/sessions/${sessionId}`);
      return s.payment_status === 'paid' ? { publicId: s.client_reference_id, ref: s.id } : null;
    },
  },
};
export const provider = () => providers[config.paymentProvider] ?? providers.test;

/** Verify a Stripe webhook and return the parsed event, or null if the signature is wrong. */
export function verifyStripeWebhook(raw, header) {
  if (!config.stripeWebhookSecret || !header) return null;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const expected = crypto.createHmac('sha256', config.stripeWebhookSecret).update(`${parts.t}.${raw.toString('utf8')}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(parts.v1 ?? '');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 600) return null;
  return JSON.parse(raw.toString('utf8'));
}
