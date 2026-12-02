import { createHmac, timingSafeEqual } from 'node:crypto';

const TOLERANCE_SECONDS = 300;

/** Real payments: Stripe Checkout (Stripe hosts the card form; we never see card data). */
export function stripeProvider({ secretKey, webhookSecret, currency, fetch = globalThis.fetch }) {
  return {
    name: 'stripe',
    async createCheckout(order, { successUrl, cancelUrl }) {
      const b = new URLSearchParams();
      b.set('mode', 'payment');
      b.set('client_reference_id', order.token);
      b.set('customer_email', order.email);
      b.set('success_url', successUrl);
      b.set('cancel_url', cancelUrl);
      const lines = order.items.map(i => ({ name: i.label ? `${i.name} (${i.label})` : i.name, cents: i.unitCents, qty: i.qty }));
      if (order.shippingCents > 0) lines.push({ name: 'Shipping', cents: order.shippingCents, qty: 1 });
      lines.forEach((l, n) => {
        b.set(`line_items[${n}][quantity]`, String(l.qty));
        b.set(`line_items[${n}][price_data][currency]`, currency.toLowerCase());
        b.set(`line_items[${n}][price_data][unit_amount]`, String(l.cents));
        b.set(`line_items[${n}][price_data][product_data][name]`, l.name);
      });
      const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: b.toString(),
      });
      if (!res.ok) throw new Error('payment provider refused the checkout');
      const s = await res.json();
      return { url: s.url, ref: s.id };
    },
    /** Returns {type:'paid', token, ref} or null for events we ignore. Throws on a bad signature. */
    parseWebhook(rawBody, signatureHeader) {
      const parts = Object.fromEntries(String(signatureHeader ?? '').split(',').map(p => p.split('=')));
      const t = Number(parts.t);
      if (!t || !parts.v1 || Math.abs(Date.now() / 1000 - t) > TOLERANCE_SECONDS) throw new Error('bad signature');
      const expected = createHmac('sha256', webhookSecret).update(`${parts.t}.${rawBody}`).digest();
      const given = Buffer.from(parts.v1, 'hex');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error('bad signature');
      const ev = JSON.parse(rawBody);
      const obj = ev.data?.object;
      if (ev.type === 'checkout.session.completed' && obj?.payment_status === 'paid' ||
          ev.type === 'checkout.session.async_payment_succeeded') {
        return { type: 'paid', token: obj.client_reference_id, ref: obj.id };
      }
      return null;
    },
  };
}

/** For trying the shop out with no Stripe account: a local page with a "pay" button. */
export function fakeProvider() {
  return {
    name: 'fake',
    async createCheckout(order, { baseUrl }) {
      return { url: `${baseUrl}/pay/fake/${order.token}`, ref: `fake_${order.token}` };
    },
    parseWebhook() { return null; },
  };
}
