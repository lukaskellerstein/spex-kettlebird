import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'kb-'));
Object.assign(process.env, {
  DB_FILE: path.join(dir, 't.db'), UPLOAD_DIR: path.join(dir, 'up'), ADMINS: 'anna:pw1,tomas:pw2',
  PAYMENT_PROVIDER: 'test', SHIPPING_CENTS: '500', FREE_SHIPPING_OVER_CENTS: '5000', SESSION_SECRET: 'test',
});
process.argv.push('--demo');
const { server } = await import('../src/server.js');
const { all, get } = await import('../src/db.js');

let base;
before(() => new Promise((r) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
after(() => server.close());

// minimal cookie jar
const jar = () => { const c = {}; return async (url, opts = {}) => {
  const res = await fetch(base + url, { redirect: 'manual', ...opts, headers: { cookie: Object.entries(c).map(([k, v]) => `${k}=${v}`).join('; '), ...opts.headers } });
  for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); c[kv.slice(0, i)] = kv.slice(i + 1); }
  return res; }; };
const post = (f, url, data) => f(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(data) });
const variant = (name, size) => get('SELECT v.* FROM variants v JOIN products p ON p.id=v.product_id WHERE p.name=? AND v.size_g IS ?', name, size);
const customer = { name: 'Eva Novak', email: 'eva@example.com', address: 'Main 1', postcode: '11000', city: 'Town', phone: '', note: '' };

test('shop lists teas by kind, hides hidden products, shows stock', async () => {
  const f = jar();
  let t = await (await f('/')).text();
  for (const k of ['Green tea', 'Black tea', 'Oolong', 'Herbal']) assert.match(t, new RegExp(k));
  assert.match(t, /Sencha Morning/);
  const p = get('SELECT id FROM products WHERE name = ?', 'Small tea cup');
  assert.match(await (await f('/product/' + p.id)).text(), /Out of stock/);
});

test('buy a tea in a size: payment, stock, emails, shipping charge', async () => {
  const f = jar();
  const v = variant('Sencha Morning', 100); // 11.90
  assert.equal((await post(f, '/basket/add', { variant: v.id, qty: 2 })).status, 303);
  const basket = await (await f('/basket')).text();
  assert.match(basket, /23\.80/); assert.match(basket, /5\.00/); // shipping charged under threshold
  assert.equal((await post(f, '/checkout', { ...customer, email: 'bad' })).status, 200);
  const res = await post(f, '/checkout', customer);
  assert.match(res.headers.get('location'), /^\/pay\/test\//);
  assert.equal(get('SELECT stock FROM variants WHERE id=?', v.id).stock, v.stock - 2); // reserved
  const o = get('SELECT * FROM orders ORDER BY id DESC');
  assert.equal(o.status, 'pending'); assert.equal(o.total_cents, 2380 + 500);
  const paid = await post(f, res.headers.get('location'), { result: 'pay' });
  assert.equal(paid.status, 303);
  assert.equal(get('SELECT status FROM orders WHERE id=?', o.id).status, 'paid');
  const mails = readdirSync(path.join(dir, 'outbox'));
  assert.ok(mails.some((m) => m.includes('eva@example.com')));
  assert.match(readFileSync(path.join(dir, 'outbox', mails.find((m) => m.includes('eva'))), 'utf8'), /Sencha Morning/);
});

test('free shipping above the threshold; cannot buy more than stock; cancel returns stock', async () => {
  const f = jar();
  const v = variant('Milk Oolong', 250); // 34.90, stock 4
  await post(f, '/basket/add', { variant: v.id, qty: 2 });
  assert.match(await (await f('/basket')).text(), /Free/);
  await post(f, '/basket/update', { ['qty_' + v.id]: 9 });
  assert.match(await (await f('/basket')).text(), /Only 4 left/);
  const res = await post(f, '/checkout', customer);
  assert.equal(get('SELECT stock FROM variants WHERE id=?', v.id).stock, 0);
  await f(res.headers.get('location').replace('/pay/test/', '/order/') + '/cancel');
  assert.equal(get('SELECT stock FROM variants WHERE id=?', v.id).stock, 4);
});

test('out-of-stock items cannot be bought', async () => {
  const f = jar();
  const v = variant('Sencha Morning', 250);
  await post(f, '/basket/add', { variant: v.id, qty: 1 });
  assert.equal((await f('/checkout')).status, 303); // empty effective basket -> back to basket
});

test('back office needs a login and works end to end', async () => {
  const anon = jar();
  assert.equal((await anon('/admin')).headers.get('location'), '/admin/login');
  assert.equal((await anon('/admin/products')).status, 303);
  assert.equal((await post(anon, '/admin/login', { user: 'anna', password: 'nope' })).status, 401);
  const a = jar();
  assert.equal((await post(a, '/admin/login', { user: 'tomas', password: 'pw2' })).status, 303);

  // add a sized tea, hidden
  const fd = new FormData();
  Object.entries({ name: 'Jasmine Pearls', category_id: get('SELECT id FROM categories WHERE slug=?', 'green').id, description: 'Scented.', hidden: '1',
    price_50: '9.50', stock_50: '5', price_100: '', stock_100: '', price_250: '30', stock_250: '2', price_0: '' }).forEach(([k, val]) => fd.append(k, val));
  fd.append('image', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], { type: 'image/png' }), 'x.png');
  assert.equal((await a('/admin/products/new', { method: 'POST', body: fd })).status, 303);
  const p = get('SELECT * FROM products WHERE name=?', 'Jasmine Pearls');
  assert.ok(p.image); assert.equal(all('SELECT * FROM variants WHERE product_id=?', p.id).length, 2);
  assert.doesNotMatch(await (await jar()('/')).text(), /Jasmine/); // hidden
  assert.equal((await jar()('/product/' + p.id)).status, 404);

  // un-hide, change price and stock
  const fd2 = new FormData();
  Object.entries({ name: 'Jasmine Pearls', category_id: p.category_id, description: 'Scented.', price_50: '10', stock_50: '7', price_100: '', stock_100: '', price_250: '30', stock_250: '2' }).forEach(([k, val]) => fd2.append(k, val));
  await a('/admin/products/' + p.id, { method: 'POST', body: fd2 });
  assert.match(await (await jar()('/')).text(), /Jasmine Pearls/);
  assert.equal(get('SELECT stock, price_cents FROM variants WHERE product_id=? AND size_g=50', p.id).price_cents, 1000);

  // non-image upload is rejected
  const fd3 = new FormData();
  Object.entries({ name: 'X', category_id: p.category_id, price_50: '1', stock_50: '1' }).forEach(([k, val]) => fd3.append(k, val));
  fd3.append('image', new Blob(['<script>'], { type: 'text/html' }), 'x.html');
  assert.equal((await a('/admin/products/new', { method: 'POST', body: fd3 })).status, 200);

  // ship the paid order
  const o = get(`SELECT * FROM orders WHERE status='paid'`);
  assert.match(await (await a('/admin')).text(), /Eva Novak/);
  await post(a, `/admin/orders/${o.id}/ship`, {});
  assert.equal(get('SELECT status FROM orders WHERE id=?', o.id).status, 'shipped');
});

test('teapots and cups have no sizes', async () => {
  const p = get('SELECT id FROM products WHERE name = ?', 'Clay teapot 0.8 l');
  const t = await (await jar()('/product/' + p.id)).text();
  assert.doesNotMatch(t, /<select/);
});
