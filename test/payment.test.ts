import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { FakePayment } from '../src/fake-payment.ts';
import { addProduct, setHidden, type NewProduct } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { freshDataFile, goodAddress, serve, startApp, Visitor } from './helpers.ts';

function item(over: Partial<NewProduct>): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

function orders(db: DatabaseSync) {
  return db.prepare('SELECT id, status, total, payment_id, token FROM orders ORDER BY id').all();
}

/** A shop with two teas, and a visitor with 2 × Sencha and 1 × Assam in the basket. */
async function shop(db: DatabaseSync) {
  const sencha = addProduct(db, item({}));
  const assam = addProduct(db, item({ kind: 'black', name: 'Assam', price: 240 }));
  const app = await serve(db);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/update', { product: String(sencha), size: '100', quantity: '2' });
  await visitor.post('/basket/add', { product: String(assam), size: '100' });
  return { app, visitor, sencha, assam };
}

test('a good checkout starts one payment for the total and opens the fake page', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shop(db);
  ctx.after(app.close);

  const res = await visitor.post('/checkout', goodAddress);
  assert.equal(res.status, 303);
  const payUrl = res.headers.get('location') ?? '';
  assert.match(payUrl, /^\/fake-pay\/[A-Za-z0-9_-]{22}$/);

  const [order] = orders(db);
  assert.equal(order?.status, 'pending');
  assert.equal(order?.total, 640 + 240 + 99);
  assert.equal(`/fake-pay/${order?.payment_id}`, payUrl);
  assert.equal(await app.payment.status(String(order?.payment_id)), 'pending');

  const page = await visitor.page(payUrl);
  assert.ok(page.includes(t.fakePayTitle));
  assert.ok(page.includes(t.price(979)));
  assert.match(page, new RegExp(`<button name="action" value="pay">${t.fakePay}</button>`));
  assert.match(page, new RegExp(`<button name="action" value="cancel">${t.fakeCancel}</button>`));
});

test('the fake page lets the person pay or cancel, once', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shop(db);
  ctx.after(app.close);

  const payUrl = (await visitor.post('/checkout', goodAddress)).headers.get('location') ?? '';
  const paid = await visitor.post(payUrl, { action: 'pay' });
  assert.equal(paid.status, 303);
  const [order] = orders(db);
  assert.equal(paid.headers.get('location'), `/payment/return/${order?.token}`);
  assert.equal(await app.payment.status(String(order?.payment_id)), 'paid');

  const late = await visitor.post(payUrl, { action: 'cancel' });
  assert.equal(late.status, 303, 'a settled payment does not change');
  assert.equal(await app.payment.status(String(order?.payment_id)), 'paid');

  const secondUrl = (await visitor.post('/checkout', goodAddress)).headers.get('location') ?? '';
  const cancelled = await visitor.post(secondUrl, { action: 'cancel' });
  assert.equal(cancelled.status, 303);
  assert.equal(await app.payment.status(String(orders(db)[1]?.payment_id)), 'cancelled');

  assert.equal((await visitor.get('/fake-pay/AAAAAAAAAAAAAAAAAAAAAA')).status, 404);
  assert.equal((await visitor.post('/fake-pay/AAAAAAAAAAAAAAAAAAAAAA', { action: 'pay' })).status, 404);
});

test('just before the payment starts, the store checks the stock again and names the item', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, sencha, assam } = await shop(db);
  ctx.after(app.close);
  await visitor.page('/checkout');

  db.prepare('UPDATE product_sizes SET stock = 1 WHERE product_id = ? AND grams = 100').run(sencha);
  setHidden(db, assam, true);
  const res = await visitor.post('/checkout', goodAddress);
  assert.equal(res.status, 409);
  const html = await res.text();
  assert.ok(html.includes(t.checkoutStockChanged));
  assert.ok(html.includes(t.basketFix(t.sizedName('Sencha', 100), 1)));
  assert.ok(html.includes(t.basketFix(t.sizedName('Assam', 100), 0)));
  assert.match(html, /name="email" value="jana@example.cz"/, 'the form keeps what was typed');
  assert.deepEqual(orders(db), [], 'no payment started');
  assert.equal(app.payment.started, 0);

  const retry = await visitor.post('/checkout', goodAddress);
  assert.equal(retry.status, 303, 'with the basket fixed, the next try starts the payment');
  assert.equal(app.payment.started, 1);
});

test('when the stock check empties the basket, the basket page says which item', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/add', { product: String(sencha), size: '100' });

  db.prepare('UPDATE product_sizes SET stock = 0 WHERE product_id = ? AND grams = 100').run(sencha);
  const res = await visitor.post('/checkout', goodAddress);
  assert.equal(res.status, 409);
  const html = await res.text();
  assert.ok(html.includes(t.basketFix(t.sizedName('Sencha', 100), 0)));
  assert.ok(html.includes(t.basketEmpty));
  assert.equal(app.payment.started, 0);
});

test('the fake provider runs offline: no network call, no key, no account', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error('network call');
  };
  try {
    const fake = new FakePayment();
    const { id, payUrl } = await fake.start({ amount: 979, reference: 'order-1', returnUrl: '/payment/return/x' });
    assert.equal(payUrl, `/fake-pay/${id}`);
    assert.equal(await fake.status(id), 'pending');
    fake.settle(id, 'failed');
    assert.equal(await fake.status(id), 'failed');
    assert.equal(await fake.status('unknown'), 'failed');
  } finally {
    globalThis.fetch = realFetch;
  }

  for (const file of ['payment.ts', 'fake-payment.ts']) {
    // Type imports vanish when the code runs, so they are left out of the check.
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').replace(/^import type .*$/gm, '');
    assert.doesNotMatch(source, /node:(http|https|net|tls|dgram|dns)['"]|\bfetch\(|process\.env/, file);
  }
});

test('the store talks to payment only through one interface', () => {
  const dir = new URL('../src/', import.meta.url);
  const users = readdirSync(dir).filter((f) => readFileSync(new URL(f, dir), 'utf8').includes('fake-payment.ts'));
  assert.deepEqual(users, ['main.ts'], 'only the start file picks the provider');
  const server = readFileSync(new URL('server.ts', dir), 'utf8');
  assert.match(server, /import type \{[^}]*PaymentProvider[^}]*\} from '\.\/payment\.ts'/);
});

test('npm start runs the fake provider with no payment key', async (ctx) => {
  const file = freshDataFile();
  const db = openDb(file);
  const sencha = addProduct(db, item({}));
  db.close();
  const app = await startApp(file);
  ctx.after(app.stop);

  const visitor = new Visitor(app.url);
  await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  const res = await visitor.post('/checkout', goodAddress);
  assert.equal(res.status, 303);
  const page = await visitor.page(res.headers.get('location') ?? '');
  assert.ok(page.includes(t.price(320 + 99)));
});
