import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

// Settings must be in place before the app code is loaded.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kettlebird-test-'));
process.env.DATA_DIR = dataDir;
process.env.PAYMENT_PROVIDER = 'mock';
process.env.SHIP_COUNTRY = 'Germany';
process.env.SHIPPING_FLAT_CENTS = '490';
process.env.FREE_SHIPPING_FROM_CENTS = '5000';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';

const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const shop = await import('../src/shop.js');
const { addAdmin } = await import('../src/auth.js');
const { signStripePayload } = await import('../src/payment.js');
const { config } = await import('../src/config.js');

let db, server, base;

before(async () => {
  db = openDb(':memory:');
  addAdmin(db, 'owner@example.com', 'correct horse battery');
  server = http.createServer(createApp(db));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

// A tiny browser: keeps cookies, follows no redirects automatically.
function browser() {
  const jar = {};
  return async function req(method, url, body, headers = {}) {
    const init = { method, redirect: 'manual', headers: { ...headers, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } };
    if (body instanceof FormData) init.body = body;
    else if (body) { init.body = new URLSearchParams(body).toString(); init.headers['content-type'] = 'application/x-www-form-urlencoded'; }
    const res = await fetch(base + url, init);
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';'); const i = kv.indexOf('=');
      const val = decodeURIComponent(kv.slice(i + 1));
      if (/Max-Age=0/i.test(c) || val === '') delete jar[kv.slice(0, i)]; else jar[kv.slice(0, i)] = val;
    }
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  };
}

const addr = { name: 'Eva Novak', email: 'eva@example.com', address1: 'Teastrasse 1', postal_code: '10115', city: 'Berlin', country_ok: 'on' };
const variantsOf = (name) => shop.listProducts(db, { admin: true }).find((p) => p.name === name).variants;

test('owner adds teas and a teapot in the back office', async () => {
  const b = browser();
  let r = await b('POST', '/admin/login', { email: 'owner@example.com', password: 'wrong' });
  assert.equal(r.status, 401);
  r = await b('POST', '/admin/login', { email: 'owner@example.com', password: 'correct horse battery' });
  assert.equal(r.status, 303);
  r = await b('GET', '/admin/products/new');
  const csrf = r.text.match(/name="_csrf" value="([^"]+)"/)[1];
  const cat = (slug) => String(db.prepare('SELECT id FROM categories WHERE slug=?').get(slug).id);

  // without the csrf token nothing is saved
  r = await b('POST', '/admin/products', { name: 'Evil', categoryId: cat('green') });
  assert.equal(r.status, 403);

  const fd = new FormData();
  Object.entries({ _csrf: csrf, name: 'Sencha', categoryId: cat('green'), description: 'Fresh & <b>green</b>', active: 'on',
    price_50: '6,50', stock_50: '10', active_50: 'on', price_100: '11.90', stock_100: '3', active_100: 'on',
    price_250: '', stock_250: '' }).forEach(([k, v]) => fd.append(k, v));
  fd.append('image', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0])], { type: 'image/png' }), 'x.png');
  r = await b('POST', '/admin/products', fd);
  assert.equal(r.status, 303, r.text.slice(0, 300));
  const sencha = shop.listProducts(db, { admin: true }).find((p) => p.name === 'Sencha');
  assert.deepEqual(sencha.variants.filter((v) => v.active).map((v) => [v.label, v.price_cents, v.stock]), [['50 g', 650, 10], ['100 g', 1190, 3]]);
  assert.match(sencha.image, /\.png$/);

  const bad = new FormData();
  Object.entries({ _csrf: csrf, name: 'Fake', categoryId: cat('green'), price_50: 'abc', stock_50: '1', active_50: 'on' }).forEach(([k, v]) => bad.append(k, v));
  bad.append('image', new Blob(['<script>'], { type: 'image/png' }), 'x.png');
  assert.equal((await b('POST', '/admin/products', bad)).status, 422);

  const ware = new FormData();
  Object.entries({ _csrf: csrf, name: 'Teapot', categoryId: cat('teaware'), price: '42', stock: '2', active: 'on' }).forEach(([k, v]) => ware.append(k, v));
  assert.equal((await b('POST', '/admin/products', ware)).status, 303);
  const pot = variantsOf('Teapot');
  assert.equal(pot.length, 1);
  assert.equal(pot[0].label, '');
});

test('shop pages show teas by kind, escape text, hide hidden teas', async () => {
  const b = browser();
  let r = await b('GET', '/c/green');
  assert.match(r.text, /Sencha/);
  r = await b('GET', '/p/sencha');
  assert.match(r.text, /Fresh &amp; &lt;b&gt;green&lt;\/b&gt;/);
  assert.match(r.text, /Only 3 left|In stock/);
  assert.equal((await b('GET', '/c/black')).text.includes('Sencha'), false);

  const admin = browser();
  await admin('POST', '/admin/login', { email: 'owner@example.com', password: 'correct horse battery' });
  const csrf = (await admin('GET', '/admin/products')).text.match(/name="_csrf" value="([^"]+)"/)[1];
  const id = shop.listProducts(db, { admin: true }).find((p) => p.name === 'Teapot').id;
  await admin('POST', `/admin/products/${id}/hide`, { _csrf: csrf });
  assert.equal((await b('GET', '/p/teapot')).status, 404);
  await admin('POST', `/admin/products/${id}/show`, { _csrf: csrf });
  assert.equal((await b('GET', '/p/teapot')).status, 200);
});

test('anonymous visitors cannot reach the back office', async () => {
  const b = browser();
  for (const p of ['/admin', '/admin/products', '/admin/orders/1', '/admin/products/new']) {
    const r = await b('GET', p);
    assert.equal(r.status, 303); assert.equal(r.location, '/admin/login');
  }
  assert.equal((await b('POST', '/admin/orders/1/ship', {})).status, 303);
});

test('customer buys tea: basket, shipping, payment, confirmation email, stock', async () => {
  const b = browser();
  const [s50, s100] = variantsOf('Sencha');
  let r = await b('POST', '/basket/add', { variant: s50.id, qty: '2' });
  assert.equal(r.status, 303);
  r = await b('GET', '/basket');
  assert.match(r.text, /Sencha \(50 g\)/);
  assert.match(r.text, /€4\.90/); // 13.00 is under the free-shipping limit
  r = await b('POST', '/checkout', { ...addr, email: 'nope' });
  assert.equal(r.status, 422);
  r = await b('POST', '/checkout', { ...addr, country_ok: '' });
  assert.equal(r.status, 422);

  r = await b('POST', '/checkout', addr);
  assert.equal(r.status, 303);
  assert.match(r.location, /\/pay\/mock\//);
  assert.equal(variantsOf('Sencha')[0].stock, 8); // reserved
  const token = r.location.split('/').pop();

  assert.match((await b('GET', '/basket')).text, /empty/);
  r = await b('GET', `/order/${token}`);
  assert.match(r.text, /not paid yet/);

  r = await b('POST', `/pay/mock/${token}`, { result: 'paid' });
  r = await b('GET', `/order/${token}`);
  assert.match(r.text, /We have your payment/);
  await b('POST', `/pay/mock/${token}`, { result: 'paid' }); // double click
  const mails = fs.readdirSync(path.join(dataDir, 'outbox'));
  assert.equal(mails.length, 1);
  assert.match(mails[0], /eva@example\.com/);
  const eml = fs.readFileSync(path.join(dataDir, 'outbox', mails[0]), 'utf8');
  assert.match(Buffer.from(eml.split('\r\n\r\n')[1], 'base64').toString(), /KB-10\d\d/);
});

test('owner sees the paid order and marks it shipped', async () => {
  const admin = browser();
  await admin('POST', '/admin/login', { email: 'owner@example.com', password: 'correct horse battery' });
  let r = await admin('GET', '/admin');
  assert.match(r.text, /Eva Novak/);
  const id = db.prepare(`SELECT id FROM orders WHERE status='paid'`).get().id;
  r = await admin('GET', `/admin/orders/${id}`);
  const csrf = r.text.match(/name="_csrf" value="([^"]+)"/)[1];
  assert.match(r.text, /Teastrasse 1/);
  await admin('POST', `/admin/orders/${id}/ship`, { _csrf: csrf });
  assert.equal(shop.getOrder(db, id).status, 'shipped');
  assert.equal(fs.readdirSync(path.join(dataDir, 'outbox')).length, 2);
  await admin('POST', `/admin/orders/${id}/ship`, { _csrf: csrf }); // again: no second email
  assert.equal(fs.readdirSync(path.join(dataDir, 'outbox')).length, 2);
});

test('free shipping above the limit; last items cannot be bought twice', async () => {
  const [, s100] = variantsOf('Sencha'); // stock 3, price 11.90
  assert.equal(shop.shippingFor(5000), 0);
  assert.equal(shop.shippingFor(4999), 490);

  const a = browser(); const c = browser();
  await a('POST', '/basket/add', { variant: s100.id, qty: '3' });
  await a('POST', '/basket/add', { variant: variantsOf('Teapot')[0].id, qty: '1' });
  await c('POST', '/basket/add', { variant: s100.id, qty: '2' });
  assert.match((await a('GET', '/basket')).text, /Free/);
  const ra = await a('POST', '/checkout', addr);
  assert.equal(ra.status, 303);
  const rc = await c('POST', '/checkout', addr);
  assert.equal(rc.status, 303); assert.equal(rc.location, '/basket'); // stock changed under them
  assert.match((await c('GET', '/basket')).text, /sold out|empty/i);

  // customer walks away: reservation is released
  const token = ra.location.split('/').pop();
  await a('POST', `/pay/mock/${token}`, { result: 'failed' });
  assert.equal(variantsOf('Sencha')[1].stock, 3);
});

test('unpaid reservations expire and give stock back', async () => {
  const [s50] = variantsOf('Sencha');
  const before = s50.stock;
  const o = shop.createOrder(db, { ...addr, address2: '', note: '' }, new Map([[s50.id, 1]]));
  assert.equal(variantsOf('Sencha')[0].stock, before - 1);
  db.prepare(`UPDATE orders SET created_at = datetime('now','-2 hours') WHERE id = ?`).run(o.id);
  assert.equal(shop.expireStaleOrders(db, 60), 1);
  assert.equal(variantsOf('Sencha')[0].stock, before);
  assert.equal(shop.getOrder(db, o.id).status, 'cancelled');
  // a late payment still counts and takes the stock again
  assert.equal(shop.markPaid(db, o.id), true);
  assert.equal(variantsOf('Sencha')[0].stock, before - 1);
});

test('mock payment page is closed when a real provider is configured; prices come from the database', async () => {
  const b = browser();
  const [s50] = variantsOf('Sencha');
  // a tampered cookie cannot change prices or amounts beyond stock
  b; // eslint-disable-line
  const priced = shop.priceBasket(db, new Map([[s50.id, 999], [99999, 1]]));
  assert.equal(priced.lines.length, 1);
  assert.ok(priced.lines[0].qty <= s50.stock);
  assert.equal(priced.lines[0].unit, 650);

  config.paymentProvider = 'stripe';
  try {
    const r = await b('GET', '/pay/mock/anything');
    assert.equal(r.status, 404);
  } finally { config.paymentProvider = 'mock'; }
});

test('stripe webhook: bad signatures are refused, good ones mark the order paid once', async () => {
  const [s50] = variantsOf('Sencha');
  const o = shop.createOrder(db, { ...addr, address2: '', note: '' }, new Map([[s50.id, 1]]));
  const body = JSON.stringify({ type: 'checkout.session.completed',
    data: { object: { client_reference_id: String(o.id), payment_status: 'paid', amount_total: o.total_cents } } });
  const b = browser();
  let r = await b('POST', '/webhooks/stripe', null, { 'stripe-signature': 't=1,v1=00', 'content-type': 'application/json' });
  assert.equal(r.status, 400);
  const send = () => fetch(base + '/webhooks/stripe', { method: 'POST', body, headers: { 'stripe-signature': signStripePayload(body, 'whsec_test') } });
  assert.equal((await send()).status, 200);
  assert.equal(shop.getOrder(db, o.id).status, 'paid');
  const n = fs.readdirSync(path.join(dataDir, 'outbox')).length;
  assert.equal((await send()).status, 200);
  assert.equal(fs.readdirSync(path.join(dataDir, 'outbox')).length, n);
});

test('sizes: each size has its own price and stock; teapots have none', () => {
  const sencha = variantsOf('Sencha');
  assert.deepEqual(sencha.map((v) => v.grams).filter(Boolean).sort((a, b) => a - b), [50, 100]);
  shop.saveProduct(db, { id: shop.listProducts(db, { admin: true }).find((p) => p.name === 'Sencha').id, name: 'Sencha',
    categoryId: db.prepare(`SELECT id FROM categories WHERE slug='green'`).get().id, active: true,
    variants: [{ grams: 50, price: '7', stock: '1', active: true }, { grams: 100, price: '12', stock: '2', active: false }, { grams: 250, price: '25', stock: '9', active: true }] });
  const after = shop.getProduct(db, { slug: 'sencha' });
  assert.deepEqual(after.variants.map((v) => [v.label, v.price_cents, v.stock]), [['50 g', 700, 1], ['250 g', 2500, 9]]);
  assert.throws(() => shop.saveProduct(db, { name: '', categoryId: 1, variants: [] }), /name/);
});
