// Online payment. Two providers behind one small interface:
//   mock   - a fake "pay" page for trying the shop; no money moves. NEVER use it for real customers.
//   stripe - Stripe Checkout: the customer pays on Stripe's page, so card data never touches our server.
import crypto from 'node:crypto';
import { config } from './config.js';

const STRIPE = 'https://api.stripe.com/v1';

async function stripe(method, path, form) {
  const res = await fetch(STRIPE + path, {
    method,
    headers: { Authorization: `Bearer ${config.stripeSecretKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Stripe: ${data.error?.message || res.status}`);
  return data;
}

export function checkConfig() {
  if (config.paymentProvider === 'stripe') {
    if (!config.stripeSecretKey) return 'PAYMENT_PROVIDER=stripe needs STRIPE_SECRET_KEY.';
    if (!config.stripeWebhookSecret) return 'PAYMENT_PROVIDER=stripe needs STRIPE_WEBHOOK_SECRET.';
  } else if (config.paymentProvider !== 'mock') {
    return `Unknown PAYMENT_PROVIDER "${config.paymentProvider}" (use "mock" or "stripe").`;
  }
  return null;
}

/** Start paying for an order. Returns { ref, url } where url is where to send the customer. */
export async function startPayment(order) {
  if (config.paymentProvider === 'stripe') {
    const cur = order.currency.toLowerCase();
    const form = {
      mode: 'payment',
      customer_email: order.email,
      client_reference_id: String(order.id),
      success_url: `${config.baseUrl}/order/${order.token}`,
      cancel_url: `${config.baseUrl}/order/${order.token}`,
      'metadata[order]': order.number,
      'payment_intent_data[description]': `${config.shopName} order ${order.number}`,
      // Stripe sessions can last 30 minutes at the shortest; stale orders are cleaned up on our side anyway.
    };
    const lines = order.items.map((i) => ({
      name: i.variant_label ? `${i.product_name} (${i.variant_label})` : i.product_name,
      amount: i.unit_price_cents, qty: i.qty,
    }));
    if (order.shipping_cents > 0) lines.push({ name: 'Shipping', amount: order.shipping_cents, qty: 1 });
    lines.forEach((l, n) => {
      form[`line_items[${n}][quantity]`] = String(l.qty);
      form[`line_items[${n}][price_data][currency]`] = cur;
      form[`line_items[${n}][price_data][unit_amount]`] = String(l.amount);
      form[`line_items[${n}][price_data][product_data][name]`] = l.name;
    });
    const s = await stripe('POST', '/checkout/sessions', form);
    return { ref: s.id, url: s.url };
  }
  return { ref: `mock_${crypto.randomBytes(6).toString('hex')}`, url: `${config.baseUrl}/pay/mock/${order.token}` };
}

/** Ask the provider whether an order was paid. Returns 'paid' | 'unpaid' | 'unknown'. */
export async function checkPayment(order) {
  if (config.paymentProvider !== 'stripe' || order.payment_provider !== 'stripe' || !order.payment_ref) return 'unknown';
  try {
    const s = await stripe('GET', `/checkout/sessions/${encodeURIComponent(order.payment_ref)}`);
    if (s.payment_status === 'paid' && s.amount_total === order.total_cents && s.currency === order.currency.toLowerCase()) return 'paid';
    return 'unpaid';
  } catch (e) {
    console.error('[payment]', e.message);
    return 'unknown';
  }
}

/** Verify a Stripe webhook and return its event, or null when the signature is wrong. */
export function parseStripeWebhook(rawBody, signatureHeader, now = Date.now()) {
  if (!config.stripeWebhookSecret || !signatureHeader) return null;
  const parts = Object.fromEntries(String(signatureHeader).split(',').map((p) => p.split('=')));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > 300) return null;
  const expected = crypto.createHmac('sha256', config.stripeWebhookSecret).update(`${t}.${rawBody}`).digest('hex');
  const given = String(parts.v1 || '');
  if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
  try { return JSON.parse(rawBody); } catch { return null; }
}

export function signStripePayload(rawBody, secret, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex')}`;
}
