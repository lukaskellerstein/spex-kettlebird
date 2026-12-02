import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { openDb } from '../src/db.js';
import * as catalog from '../src/catalog.js';
import * as orders from '../src/orders.js';
import * as payments from '../src/payments.js';
import { createApp } from '../src/app.js';

function boot({ provider = payments.fakeProvider() } = {}) {
  const db = openDb(':memory:');
  const sent = [];
  const config = {
    shopName: 'Kettlebird', currency: 'EUR', country: 'Czechia', baseUrl: '', sessionKey: 'k',
    users: 'anna:secret1,tom:secret2', uploadDir: null,
  };
  const app = createApp({ db, provider, send: async (m) => { sent.push(m); }, config });
  return { db, sent, app, provider };
}

let servers = [];
async function listen(ctx) {
  const server = ctx.app.listen(0);
  await new Promise(r => server.once('listening', r));
  servers.push(server);
  ctx.base = `http://127.0.0.1:${server.address().port}`;
  ctx.app.config.baseUrl = ctx.base;
  return ctx;
}
after(() => servers.forEach(s => s.close()));

function client(base) {
  const jar = new Map();
  const call = async (path, { method = 'GET', form, body, headers = {} } = {}) => {
    const h = { ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
    const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';'); const i = kv.indexOf('=');
      const v = kv.slice(i + 1); v ? jar.set(kv.slice(0, i), v) : jar.delete(kv.slice(0, i));
    }
    return { status: res.status, location: res.headers.get('location'), text: await res.text(), headers: res.headers };
  };
  return call;
}

const buyer = { name: 'Eva Novak', email: 'eva@example.com', address: 'Long St 1', city: 'Brno', postcode: '60200' };

test('the home page lists visible teas by kind, shows out of stock, and hides hidden ones', async () => {
  const ctx = await listen(boot());
  catalog.createProduct(ctx.db, { name: 'Sencha', category: 'green', description: 'Grassy', priceCents: 850, stock: 5 });
  catalog.createProduct(ctx.db, { name: 'Assam', category: 'black', priceCents: 700, stock: 0 });
  catalog.createProduct(ctx.db, { name: 'Secret', category: 'oolong', priceCents: 700, stock: 5, hidden: true });
  const { text, status } = await client(ctx.base)('/');
  assert.equal(status, 200);
  assert.match(text, /Sencha/);
  assert.match(text, /8\.50/);
  assert.match(text, /Assam[\s\S]*Out of stock/);
  assert.doesNotMatch(text, /Secret/);
});

test('product names are escaped in html', async () => {
  const ctx = await listen(boot());
  catalog.createProduct(ctx.db, { name: '<script>alert(1)</script>', category: 'green', priceCents: 100, stock: 1 });
  const { text } = await client(ctx.base)('/');
  assert.doesNotMatch(text, /<script>alert/);
  assert.match(text, /&lt;script&gt;/);
});

test('a customer buys tea without an account and gets a confirmation email', async () => {
  const ctx = await listen(boot());
  const id = catalog.createProduct(ctx.db, { name: 'Sencha', category: 'green', priceCents: 850, stock: 5 });
  const variantId = catalog.getAny(ctx.db, id).variants[0].id;
  const c = client(ctx.base);
  assert.equal((await c('/basket/add', { method: 'POST', form: { variantId, qty: 2 } })).status, 303);
  assert.match((await c('/basket')).text, /Sencha[\s\S]*17\.00/);
  const co = await c('/checkout', { method: 'POST', form: buyer });
  assert.equal(co.status, 303);
  assert.match(co.location, /\/pay\/fake\/[0-9a-f]+$/);
  assert.equal(ctx.sent.length, 0, 'no email before payment');
  const token = co.location.split('/').pop();
  assert.equal((await c(`/pay/fake/${token}`, { method: 'POST' })).status, 303);
  assert.equal(orders.getByToken(ctx.db, token).status, 'paid');
  assert.equal(ctx.sent.length, 1);
  assert.equal(ctx.sent[0].to, 'eva@example.com');
  assert.equal(catalog.getAny(ctx.db, id).variants[0].stock, 3);
  assert.match((await c(`/thanks/${token}`)).text, /Thank you/);
  assert.match((await c('/basket')).text, /empty/i, 'basket is emptied after paying');
});

test('checkout with bad details shows the problem and keeps the stock untouched', async () => {
  const ctx = await listen(boot());
  const id = catalog.createProduct(ctx.db, { name: 'Sencha', category: 'green', priceCents: 850, stock: 5 });
  const variantId = catalog.getAny(ctx.db, id).variants[0].id;
  const c = client(ctx.base);
  await c('/basket/add', { method: 'POST', form: { variantId, qty: 1 } });
  const r = await c('/checkout', { method: 'POST', form: { ...buyer, email: 'nope' } });
  assert.equal(r.status, 400);
  assert.match(r.text, /email/);
  assert.equal(catalog.getAny(ctx.db, id).variants[0].stock, 5);
});

test('walking away from the payment page returns the stock', async () => {
  const ctx = await listen(boot());
  const id = catalog.createProduct(ctx.db, { name: 'Sencha', category: 'green', priceCents: 850, stock: 5 });
  const variantId = catalog.getAny(ctx.db, id).variants[0].id;
  const c = client(ctx.base);
  await c('/basket/add', { method: 'POST', form: { variantId, qty: 1 } });
  const token = (await c('/checkout', { method: 'POST', form: buyer })).location.split('/').pop();
  assert.equal(catalog.getAny(ctx.db, id).variants[0].stock, 4);
  const r = await c(`/cancelled/${token}`);
  assert.equal(r.location, '/basket');
  assert.equal(catalog.getAny(ctx.db, id).variants[0].stock, 5);
});

test('the stripe webhook marks the order paid only with a valid signature', async () => {
  const provider = payments.stripeProvider({ secretKey: 'sk', webhookSecret: 'whsec', currency: 'eur' });
  const ctx = await listen(boot({ provider }));
  const id = catalog.createProduct(ctx.db, { name: 'Sencha', category: 'green', priceCents: 850, stock: 5 });
  const variantId = catalog.getAny(ctx.db, id).variants[0].id;
  const o = orders.createOrder(ctx.db, [{ variantId, qty: 1 }], buyer);
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_9', client_reference_id: o.token, payment_status: 'paid' } } });
  const t = Math.floor(Date.now() / 1000);
  const good = `t=${t},v1=${createHmac('sha256', 'whsec').update(`${t}.${payload}`).digest('hex')}`;
  const c = client(ctx.base);
  assert.equal((await c('/webhook/stripe', { method: 'POST', body: payload, headers: { 'stripe-signature': 't=1,v1=00' } })).status, 400);
  assert.equal(orders.getByToken(ctx.db, o.token).status, 'pending');
  assert.equal((await c('/webhook/stripe', { method: 'POST', body: payload, headers: { 'stripe-signature': good } })).status, 200);
  assert.equal(orders.getByToken(ctx.db, o.token).status, 'paid');
  assert.equal((await c('/webhook/stripe', { method: 'POST', body: payload, headers: { 'stripe-signature': good } })).status, 200);
  assert.equal(ctx.sent.length, 1, 'a repeated webhook does not send a second email');
});

test('the fake payment page does not exist when real payments are on', async () => {
  const provider = payments.stripeProvider({ secretKey: 'sk', webhookSecret: 'w', currency: 'eur' });
  const ctx = await listen(boot({ provider }));
  assert.equal((await client(ctx.base)('/pay/fake/abc', { method: 'POST' })).status, 404);
});

test('the back office is closed without a login', async () => {
  const ctx = await listen(boot());
  const c = client(ctx.base);
  for (const p of ['/admin', '/admin/products', '/admin/settings']) {
    const r = await c(p);
    assert.equal(r.status, 303);
    assert.equal(r.location, '/admin/login');
  }
  assert.equal((await c('/admin/orders/1/ship', { method: 'POST' })).status, 303);
  assert.equal((await c('/admin/login', { method: 'POST', form: { user: 'anna', password: 'wrong' } })).status, 401);
});

test('after login the owners can manage products, see new orders and ship them', async () => {
  const ctx = await listen(boot());
  const c = client(ctx.base);
  const login = await c('/admin/login', { method: 'POST', form: { user: 'anna', password: 'secret1' } });
  assert.equal(login.status, 303);
  assert.match(login.headers.getSetCookie().join(';'), /HttpOnly/);

  const created = await c('/admin/products', { method: 'POST', form: {
    name: 'Jasmine', category: 'green', description: 'Floral', sizes: 'on',
    price_0: '5.00', stock_0: '4', price_1: '9.00', stock_1: '3', price_2: '20.00', stock_2: '0' } });
  assert.equal(created.status, 303);
  const p = catalog.listAll(ctx.db)[0];
  assert.deepEqual(p.variants.map(v => [v.label, v.priceCents, v.stock]), [['50 g', 500, 4], ['100 g', 900, 3], ['250 g', 2000, 0]]);

  await c(`/admin/products/${p.id}`, { method: 'POST', form: { name: 'Jasmine', category: 'green', description: 'Floral', hidden: 'on',
    sizes: 'on', price_0: '5.00', stock_0: '4', price_1: '9.00', stock_1: '3', price_2: '20.00', stock_2: '0',
    id_0: p.variants[0].id, id_1: p.variants[1].id, id_2: p.variants[2].id } });
  assert.equal(catalog.getAny(ctx.db, p.id).hidden, true);

  const other = catalog.createProduct(ctx.db, { name: 'Assam', category: 'black', priceCents: 700, stock: 5 });
  const o = orders.createOrder(ctx.db, [{ variantId: catalog.getAny(ctx.db, other).variants[0].id, qty: 1 }], buyer);
  orders.markPaid(ctx.db, o.token, 'x');
  assert.match((await c('/admin')).text, /Eva Novak/);
  assert.equal((await c(`/admin/orders/${o.id}/ship`, { method: 'POST' })).status, 303);
  assert.equal(orders.getById(ctx.db, o.id).status, 'shipped');
  assert.match(ctx.sent.at(-1).subject, /on its way/);

  await c('/admin/settings', { method: 'POST', form: { shipping: '3.50' } });
  assert.equal(orders.priceBasket(ctx.db, [{ variantId: catalog.getAny(ctx.db, other).variants[0].id, qty: 1 }]).shippingCents, 350);
});

test('a sized tea is added to the basket by choosing a size', async () => {
  const ctx = await listen(boot());
  const id = catalog.createProduct(ctx.db, { name: 'Sencha', category: 'green', variants: [
    { label: '50 g', priceCents: 500, stock: 3 }, { label: '100 g', priceCents: 900, stock: 0 }, { label: '250 g', priceCents: 2000, stock: 7 }] });
  const page = (await client(ctx.base)(`/p/${id}`)).text;
  assert.match(page, /50 g/);
  assert.match(page, /250 g/);
  assert.match(page, /100 g[^<]*[\s\S]{0,80}(out of stock|Out of stock)/i);
});
