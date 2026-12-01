// The basket stays until its order is paid (spec 002, A15): the next day, after the
// browser closes, and after a restart of the store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { addProduct, setHidden, updateProduct, type NewProduct } from '../src/products.ts';
import { BASKET_COOKIE } from '../src/basket.ts';
import { basketLines, freshDataFile, goodAddress, serve, startApp, Visitor } from './helpers.ts';

function item(over: Partial<NewProduct>): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

/** Three teas in a new data file. The file is closed again, so an app can open it. */
function shopFile() {
  const file = freshDataFile();
  const db = openDb(file);
  const sencha = addProduct(db, item({}));
  const assam = addProduct(db, item({ kind: 'black', name: 'Assam', price: 240, stock: 3 }));
  const rooibos = addProduct(db, item({ kind: 'herbal', name: 'Rooibos', price: 180, stock: 9 }));
  db.close();
  return { file, sencha, assam, rooibos };
}

/** Three lines, not in the order of the product ids. */
async function fillBasket(visitor: Visitor, ids: { sencha: number; assam: number; rooibos: number }) {
  await visitor.post('/basket/add', { product: String(ids.rooibos), size: '100' });
  await visitor.post('/basket/add', { product: String(ids.sencha), size: '100' });
  await visitor.post('/basket/update', { product: String(ids.sencha), size: '100', quantity: '3' });
  await visitor.post('/basket/add', { product: String(ids.assam), size: '100' });
}

/**
 * The browser closes: cookies with no Max-Age and no Expires end. The new browser keeps
 * only the cookies that last.
 */
async function reopenBrowser(base: string, setCookie: string[], jar: Map<string, string>): Promise<Visitor> {
  const lasting = setCookie
    .filter((c) => /;\s*(max-age=[1-9]\d*|expires=)/i.test(c))
    .map((c) => c.split(';')[0]!.split('=')[0]!.trim());
  const next = new Visitor(base);
  for (const name of lasting) {
    const value = jar.get(name);
    if (value) next.jar.set(name, value);
  }
  return next;
}

test('the basket cookie has a Max-Age, so it does not end when the browser closes', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const app = await serve(db);
  ctx.after(app.close);

  const visitor = new Visitor(app.url);
  const res = await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  const [cookie = ''] = res.headers.getSetCookie();
  const maxAge = Number(cookie.match(/;\s*Max-Age=(\d+)/i)?.[1] ?? 0);
  assert.ok(maxAge >= 24 * 60 * 60, `Max-Age ${maxAge}: the basket must live at least to the next day`);

  const later = await reopenBrowser(app.url, [cookie], visitor.jar);
  assert.deepEqual([...later.jar.keys()], [BASKET_COOKIE]);
  assert.deepEqual([...basketLines(await later.page('/basket'))], [['Sencha', 1]]);
});

test('after a restart of the store, the same cookie finds the same lines in the same order', async (ctx) => {
  const shop = shopFile();
  const first = await startApp(shop.file);
  ctx.after(() => first.stop());
  const visitor = new Visitor(first.url);
  await fillBasket(visitor, shop);
  const before = [...basketLines(await visitor.page('/basket'))];
  assert.deepEqual(before, [['Rooibos', 1], ['Sencha', 3], ['Assam', 1]]);
  first.stop();

  // A second app on the same data file, and a browser that was closed in between.
  const second = await startApp(shop.file);
  ctx.after(() => second.stop());
  const next = new Visitor(second.url);
  next.jar.set(BASKET_COOKIE, visitor.jar.get(BASKET_COOKIE)!);
  assert.deepEqual([...basketLines(await next.page('/basket'))], before);
  const checkout = await next.page('/checkout');
  const names = [...checkout.matchAll(/<td class="name">([\s\S]*?)<\/td>/g)].map((m) => m[1]);
  assert.deepEqual(names, ['Rooibos', 'Sencha', 'Assam']);
});

test('a pending order that a restart leaves behind keeps the basket as it was', async (ctx) => {
  const shop = shopFile();
  const first = await startApp(shop.file);
  ctx.after(() => first.stop());
  const visitor = new Visitor(first.url);
  await fillBasket(visitor, shop);
  const before = [...basketLines(await visitor.page('/basket'))];

  // The person goes to the payment page, and never pays or cancels. The store restarts.
  const pay = await visitor.post('/checkout', goodAddress);
  assert.match(pay.headers.get('location') ?? '', /^\/fake-pay\//);
  first.stop();
  const second = await startApp(shop.file);
  ctx.after(() => second.stop());
  const next = new Visitor(second.url);
  next.jar.set(BASKET_COOKIE, visitor.jar.get(BASKET_COOKIE)!);
  assert.deepEqual([...basketLines(await next.page('/basket'))], before);

  // The payment page of the first app is gone. Coming back from it leaves the basket.
  const db = openDb(shop.file);
  const { token } = db.prepare('SELECT token FROM orders').get() as { token: string };
  const back = await next.get(`/payment/return/${token}`);
  assert.equal(back.headers.get('location'), '/basket?notice=unpaid');
  assert.deepEqual([...basketLines(await next.page('/basket'))], before);
  const stock = db.prepare('SELECT name, stock FROM products ORDER BY id').all();
  db.close();
  assert.deepEqual(
    stock.map((p) => [p.name, p.stock]),
    [['Sencha', 5], ['Assam', 3], ['Rooibos', 9]],
  );

  // The same basket still goes to a paid order, and only then empties.
  const again = (await next.post('/checkout', goodAddress)).headers.get('location') ?? '';
  const done = (await next.post(again, { action: 'pay' })).headers.get('location') ?? '';
  assert.equal((await next.get(done)).status, 200);
  assert.equal(basketLines(await next.page('/basket')).size, 0);
});

function linesOf(db: DatabaseSync, basket: string) {
  return db
    .prepare('SELECT product_id, quantity FROM basket_items WHERE basket_id = ? ORDER BY id')
    .all(basket)
    .map((r) => [Number(r.product_id), Number(r.quantity)]);
}

test('only a paid order, the visitor, or a product that sells out or is hidden takes a line out', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({ stock: 10 }));
  const assam = addProduct(db, item({ kind: 'black', name: 'Assam', price: 240, stock: 6 }));
  const rooibos = addProduct(db, item({ kind: 'herbal', name: 'Rooibos', price: 180, stock: 9 }));
  const pot = addProduct(db, item({ kind: 'teaware', name: 'Konvice', price: 990, stock: 2 }));
  const app = await serve(db);
  ctx.after(app.close);

  const jana = new Visitor(app.url);
  for (const id of [sencha, assam, rooibos, pot]) {
    await jana.post('/basket/add', { product: String(id), ...(id === pot ? {} : { size: '100' }) });
  }
  await jana.post('/basket/update', { product: String(sencha), size: '100', quantity: '2' });
  const basket = jana.jar.get(BASKET_COOKIE)!;
  const full = [[sencha, 2], [assam, 1], [rooibos, 1], [pot, 1]];
  assert.deepEqual(linesOf(db, basket), full);

  // None of these take a line out.
  const petr = new Visitor(app.url);
  await petr.post('/basket/update', { product: String(sencha), size: '100', quantity: '3' });
  const payUrl = (await petr.post('/checkout', goodAddress)).headers.get('location') ?? '';
  await petr.get((await petr.post(payUrl, { action: 'pay' })).headers.get('location') ?? '');
  assert.equal(Number(db.prepare("SELECT count(*) AS n FROM orders WHERE status = 'paid'").get()?.n), 1);
  updateProduct(db, assam, { name: 'Assam TGFOP', kind: 'black', description: 'Silný.', price: 260, stock: 4 });
  await jana.page('/');
  await jana.page('/checkout');
  assert.equal((await jana.post('/checkout', { ...goodAddress, postal_code: '1' })).status, 422);
  const cancelUrl = (await jana.post('/checkout', goodAddress)).headers.get('location') ?? '';
  await jana.get((await jana.post(cancelUrl, { action: 'cancel' })).headers.get('location') ?? '');
  await jana.page('/basket');
  assert.deepEqual(linesOf(db, basket), full);

  // The visitor takes a line out.
  await jana.post('/basket/remove', { product: String(rooibos), size: '100' });
  assert.deepEqual(linesOf(db, basket), [[sencha, 2], [assam, 1], [pot, 1]]);
  // A product that is hidden, or sells out, leaves the basket when the visitor next looks.
  setHidden(db, assam, true);
  db.prepare('UPDATE products SET stock = 0 WHERE id = ?').run(pot);
  await jana.page('/basket');
  assert.deepEqual(linesOf(db, basket), [[sencha, 2]]);
  // A paid order empties the basket.
  const lastPay = (await jana.post('/checkout', goodAddress)).headers.get('location') ?? '';
  await jana.get((await jana.post(lastPay, { action: 'pay' })).headers.get('location') ?? '');
  assert.deepEqual(linesOf(db, basket), []);
});

// Each visit renews the basket cookie for 400 days (spec 002, A16 and D14).
const FOUR_HUNDRED_DAYS = 400 * 24 * 60 * 60;
const renewed = (id: string) => `${BASKET_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${FOUR_HUNDRED_DAYS}`;
const basketCookies = (res: Response) => res.headers.getSetCookie().filter((c) => c.startsWith(`${BASKET_COOKIE}=`));

test('a new basket cookie lasts 400 days', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const app = await serve(db);
  ctx.after(app.close);
  assert.equal(FOUR_HUNDRED_DAYS, 34_560_000);

  const visitor = new Visitor(app.url);
  const res = await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  assert.deepEqual(basketCookies(res), [renewed(visitor.jar.get(BASKET_COOKIE)!)]);
});

test('every store page renews the basket cookie for 400 days, with the same id', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  const id = visitor.jar.get(BASKET_COOKIE)!;

  const visits: [string, () => Promise<Response>][] = [
    ['GET /', () => visitor.get('/')],
    ['HEAD /', () => fetch(`${app.url}/`, { method: 'HEAD', headers: { Cookie: visitor.cookie } })],
    ['GET /basket', () => visitor.get('/basket')],
    ['GET /checkout', () => visitor.get('/checkout')],
    ['POST /checkout', () => visitor.post('/checkout', { ...goodAddress, email: 'no' })],
    ['GET /terms', () => visitor.get('/terms')],
    ['GET /privacy', () => visitor.get('/privacy')],
    ['POST /basket/add', () => visitor.post('/basket/add', { product: String(sencha), size: '100' })],
    ['POST /basket/update', () => visitor.post('/basket/update', { product: String(sencha), size: '100', quantity: '1' })],
    ['GET /payment/return/…', () => visitor.get('/payment/return/AAAAAAAAAAAAAAAAAAAAAA')],
    ['GET a page that does not exist', () => visitor.get('/no-such-page')],
    ['POST /basket/remove', () => visitor.post('/basket/remove', { product: String(sencha), size: '100' })],
    ['GET / with an empty basket', () => visitor.get('/')],
  ];
  for (const [name, visit] of visits) {
    const res = await visit();
    await res.arrayBuffer();
    assert.deepEqual(basketCookies(res), [renewed(id)], name);
  }
});

test('the back office and the photos do not touch the basket cookie', async (ctx) => {
  const db = openDb(':memory:');
  const photo = { bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), type: 'image/svg+xml' };
  const sencha = addProduct(db, { ...item({}), photo });
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/add', { product: String(sencha), size: '100' });

  for (const path of ['/admin', '/admin/sign-in', `/admin/products/${sencha}`, `/photos/${sencha}`, '/photos/999']) {
    const res = await visitor.get(path);
    await res.arrayBuffer();
    assert.deepEqual(basketCookies(res), [], path);
  }
});

test('a visitor with no basket cookie, or a cookie that is not a basket id, gets no cookie', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const app = await serve(db);
  ctx.after(app.close);

  for (const cookie of ['', `${BASKET_COOKIE}=../../etc`, `${BASKET_COOKIE}=`]) {
    const visitor = new Visitor(app.url);
    visitor.cookie = cookie;
    const visits: [string, () => Promise<Response>][] = [
      ['GET /', () => visitor.get('/')],
      ['GET /basket', () => visitor.get('/basket')],
      ['GET /checkout', () => visitor.get('/checkout')],
      ['GET /terms', () => visitor.get('/terms')],
      ['GET a page that does not exist', () => visitor.get('/no-such-page')],
      ['POST /basket/remove', () => visitor.post('/basket/remove', { product: String(sencha), size: '100' })],
    ];
    for (const [name, visit] of visits) {
      const res = await visit();
      await res.arrayBuffer();
      assert.deepEqual(basketCookies(res), [], `${name} with cookie "${cookie}"`);
    }
  }
});
