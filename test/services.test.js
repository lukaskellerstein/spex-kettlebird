import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import * as payments from '../src/payments.js';
import * as mailer from '../src/mailer.js';
import * as auth from '../src/auth.js';

const order = {
  id: 7, token: 'tok123', name: 'Eva Novak', email: 'eva@example.com', address: 'Long St 1', city: 'Brno', postcode: '60200',
  subtotalCents: 1700, shippingCents: 490, totalCents: 2190,
  items: [{ name: 'Sencha', label: '100 g', unitCents: 850, qty: 2 }],
};

test('stripe checkout sends the order lines and shipping and returns the hosted page url', async () => {
  let seen;
  const fetch = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ id: 'cs_1', url: 'https://stripe.test/pay' }) }; };
  const p = payments.stripeProvider({ secretKey: 'sk_test', webhookSecret: 'whsec', currency: 'eur', fetch });
  const res = await p.createCheckout(order, { successUrl: 'https://shop/ok', cancelUrl: 'https://shop/no' });
  assert.equal(res.url, 'https://stripe.test/pay');
  assert.equal(seen.url, 'https://api.stripe.com/v1/checkout/sessions');
  assert.equal(seen.init.headers.Authorization, 'Bearer sk_test');
  const body = new URLSearchParams(seen.init.body);
  assert.equal(body.get('client_reference_id'), 'tok123');
  assert.equal(body.get('customer_email'), 'eva@example.com');
  assert.equal(body.get('line_items[0][price_data][unit_amount]'), '850');
  assert.equal(body.get('line_items[0][quantity]'), '2');
  assert.equal(body.get('line_items[1][price_data][unit_amount]'), '490');
});

test('stripe webhook: a valid signature is accepted, a forged or stale one is refused', () => {
  const p = payments.stripeProvider({ secretKey: 'sk', webhookSecret: 'whsec', currency: 'eur' });
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', client_reference_id: 'tok123', payment_status: 'paid' } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = (ts, secret) => `t=${ts},v1=${createHmac('sha256', secret).update(`${ts}.${payload}`).digest('hex')}`;
  assert.deepEqual(p.parseWebhook(payload, sig(t, 'whsec')), { type: 'paid', token: 'tok123', ref: 'cs_1' });
  assert.throws(() => p.parseWebhook(payload, sig(t, 'other')), /signature/);
  assert.throws(() => p.parseWebhook(payload, sig(t - 3600, 'whsec')), /signature/);
  assert.throws(() => p.parseWebhook(payload, undefined), /signature/);
});

test('the fake provider sends the customer to a local pay page', async () => {
  const p = payments.fakeProvider();
  const res = await p.createCheckout(order, { successUrl: 'x', cancelUrl: 'y', baseUrl: 'http://localhost:3000' });
  assert.equal(res.url, 'http://localhost:3000/pay/fake/tok123');
});

test('the confirmation email lists the items, shipping, total and address', () => {
  const m = mailer.confirmationEmail(order, { shopName: 'Kettlebird', currency: 'EUR' });
  assert.equal(m.to, 'eva@example.com');
  assert.match(m.subject, /Kettlebird/);
  assert.match(m.subject, /#7/);
  assert.match(m.text, /2 × Sencha \(100 g\)/);
  assert.match(m.text, /21\.90/);
  assert.match(m.text, /Long St 1/);
});

test('email via resend posts to the api; with no key it only logs', async () => {
  let seen;
  const fetch = async (url, init) => { seen = { url, init }; return { ok: true }; };
  const send = mailer.makeSender({ resendKey: 're_1', from: 'shop@k.test', fetch });
  await send({ to: 'a@b.cz', subject: 'S', text: 'T' });
  assert.equal(seen.url, 'https://api.resend.com/emails');
  assert.equal(JSON.parse(seen.init.body).to[0], 'a@b.cz');
  const logged = [];
  const logSend = mailer.makeSender({ log: (m) => logged.push(m) });
  await logSend({ to: 'a@b.cz', subject: 'S', text: 'T' });
  assert.equal(logged.length, 1);
});

test('admin login: right password gives a session, wrong password does not', () => {
  const users = auth.parseUsers('anna:secret1, tom:secret2');
  assert.equal(auth.checkLogin(users, 'anna', 'secret1'), true);
  assert.equal(auth.checkLogin(users, 'anna', 'secret2'), false);
  assert.equal(auth.checkLogin(users, 'nobody', 'x'), false);
});

test('session cookies are signed, tamper-proof and expire', () => {
  const now = 1_000_000;
  const c = auth.signSession('anna', 'key', now);
  assert.equal(auth.readSession(c, 'key', now + 1000), 'anna');
  assert.equal(auth.readSession(c, 'other-key', now + 1000), null);
  const forged = Buffer.from(JSON.stringify({ u: 'tom', exp: now + 999999 })).toString('base64url') + '.' + c.split('.')[1];
  assert.equal(auth.readSession(forged, 'key', now + 1000), null);
  assert.equal(auth.readSession(c, 'key', now + auth.SESSION_MS + 1), null);
  assert.equal(auth.readSession('garbage', 'key', now), null);
});

test('login attempts are limited per address', () => {
  const lim = auth.makeLimiter({ max: 3, windowMs: 1000 });
  assert.equal(lim.hit('1.1.1.1', 0), true);
  assert.equal(lim.hit('1.1.1.1', 1), true);
  assert.equal(lim.hit('1.1.1.1', 2), true);
  assert.equal(lim.hit('1.1.1.1', 3), false);
  assert.equal(lim.hit('2.2.2.2', 3), true);
  assert.equal(lim.hit('1.1.1.1', 2000), true);
});
