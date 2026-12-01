import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { addProduct, setHidden, type NewProduct } from '../src/products.ts';
import {
  addToBasket,
  BASKET_COOKIE,
  newBasketId,
  readBasket,
  removeFromBasket,
  setAmount,
} from '../src/basket.ts';
import { t } from '../src/texts.ts';
import { basketLines, cards, serve, Visitor } from './helpers.ts';

function item(over: Partial<NewProduct>): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

function setStock(db: DatabaseSync, id: number, stock: number): void {
  db.prepare('UPDATE product_sizes SET stock = ? WHERE product_id = ? AND grams = 100').run(stock, id);
}

function amounts(db: DatabaseSync, basket: string): Record<string, number> {
  return Object.fromEntries(readBasket(db, basket).lines.map((l) => [l.name, l.quantity]));
}

// --- The basket in the data file ---

test('add, change the amount, and remove', () => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const basket = newBasketId();

  assert.equal(addToBasket(db, basket, sencha, 100), 'added');
  assert.equal(addToBasket(db, basket, sencha, 100), 'added');
  assert.deepEqual(amounts(db, basket), { Sencha: 2 });

  assert.equal(setAmount(db, basket, sencha, 100, 4), 'changed');
  assert.deepEqual(amounts(db, basket), { Sencha: 4 });

  removeFromBasket(db, basket, sencha, 100);
  assert.deepEqual(amounts(db, basket), {});

  addToBasket(db, basket, sencha, 100);
  assert.equal(setAmount(db, basket, sencha, 100, 0), 'removed');
  assert.deepEqual(amounts(db, basket), {});
});

test('a line shows the name, the price and the amount', () => {
  const db = openDb(':memory:');
  const pot = addProduct(db, item({ kind: 'teaware', name: 'Litinová konvice', price: 1290, stock: 4 }));
  const basket = newBasketId();
  addToBasket(db, basket, pot, null);
  addToBasket(db, basket, pot, null);

  assert.deepEqual(readBasket(db, basket).lines, [
    { productId: pot, grams: null, name: 'Litinová konvice', price: 1290, quantity: 2, stock: 4, lineTotal: 2580 },
  ]);
});

test('two baskets are separate', () => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const assam = addProduct(db, item({ kind: 'black', name: 'Assam' }));
  const first = newBasketId();
  const second = newBasketId();
  assert.notEqual(first, second);

  addToBasket(db, first, sencha, 100);
  addToBasket(db, second, assam, 100);
  addToBasket(db, second, assam, 100);

  assert.deepEqual(amounts(db, first), { Sencha: 1 });
  assert.deepEqual(amounts(db, second), { Assam: 2 });
});

test('the basket never holds more than the stock', () => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({ stock: 2 }));
  const basket = newBasketId();

  assert.equal(addToBasket(db, basket, sencha, 100), 'added');
  assert.equal(addToBasket(db, basket, sencha, 100), 'added');
  assert.equal(addToBasket(db, basket, sencha, 100), 'limit');
  assert.deepEqual(amounts(db, basket), { Sencha: 2 });

  assert.equal(setAmount(db, basket, sencha, 100, 9), 'limit');
  assert.deepEqual(amounts(db, basket), { Sencha: 2 });
  assert.equal(setAmount(db, basket, sencha, 100, 1), 'changed');
  assert.deepEqual(amounts(db, basket), { Sencha: 1 });
});

test('a sold-out or hidden product cannot go into the basket', () => {
  const db = openDb(':memory:');
  const soldOut = addProduct(db, item({ name: 'Gunpowder', stock: 0 }));
  const hidden = addProduct(db, item({ name: 'Gyokuro', hidden: true }));
  const basket = newBasketId();

  assert.equal(addToBasket(db, basket, soldOut, 100), 'unavailable');
  assert.equal(addToBasket(db, basket, hidden, 100), 'unavailable');
  assert.equal(addToBasket(db, basket, 9999, 100), 'unavailable');
  assert.equal(setAmount(db, basket, soldOut, 100, 1), 'unavailable');
  assert.equal(setAmount(db, basket, hidden, 100, 1), 'unavailable');
  assert.deepEqual(amounts(db, basket), {});
});

test('when the stock drops or a product is hidden, the basket follows and says so', () => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({ stock: 5 }));
  const assam = addProduct(db, item({ kind: 'black', name: 'Assam', stock: 5 }));
  const earl = addProduct(db, item({ kind: 'black', name: 'Earl Grey', stock: 5 }));
  const basket = newBasketId();
  setAmount(db, basket, sencha, 100, 4);
  setAmount(db, basket, assam, 100, 2);
  setAmount(db, basket, earl, 100, 3);

  setStock(db, sencha, 1);
  setStock(db, assam, 0);
  setHidden(db, earl, true);

  const { lines, fixes } = readBasket(db, basket);
  assert.deepEqual(
    lines.map((l) => [l.name, l.quantity]),
    [['Sencha', 1]],
  );
  assert.deepEqual(fixes, [
    { name: 'Sencha', grams: 100, now: 1 },
    { name: 'Assam', grams: 100, now: 0 },
    { name: 'Earl Grey', grams: 100, now: 0 },
  ]);
  assert.deepEqual(readBasket(db, basket).fixes, [], 'the fix is saved, so it shows once');
});

test('a basket id is random, with 128 bits', () => {
  const ids = new Set(Array.from({ length: 100 }, newBasketId));
  assert.equal(ids.size, 100);
  for (const id of ids) assert.match(id, /^[A-Za-z0-9_-]{22}$/);
});

// --- The basket in the browser ---

test('a visitor adds from the store page, changes the amount and removes, from page to page', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({ stock: 5 }));
  addProduct(db, item({ kind: 'black', name: 'Assam', stock: 3 }));
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);

  const store = cards(await visitor.page('/'));
  const form = store.get('Sencha') ?? '';
  assert.match(form, /<form method="post" action="\/basket\/add">/);
  assert.match(form, new RegExp(`<input type="hidden" name="product" value="${sencha}">`));
  assert.ok(form.includes(t.addToBasket));

  const added = await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  assert.equal(added.status, 303);
  assert.equal(added.headers.get('location'), '/basket');
  assert.deepEqual([...basketLines(await visitor.page('/basket'))], [['Sencha', 1]]);

  await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  await visitor.page('/');
  assert.deepEqual([...basketLines(await visitor.page('/basket'))], [['Sencha', 2]]);

  const changed = await visitor.post('/basket/update', { product: String(sencha), size: '100', quantity: '4' });
  assert.equal(changed.status, 303);
  assert.equal(changed.headers.get('location'), '/basket');
  await visitor.page('/');
  assert.deepEqual([...basketLines(await visitor.page('/basket'))], [['Sencha', 4]]);

  const removed = await visitor.post('/basket/remove', { product: String(sencha), size: '100' });
  assert.equal(removed.status, 303);
  const empty = await visitor.page('/basket');
  assert.equal(basketLines(empty).size, 0);
  assert.ok(empty.includes(t.basketEmpty));
});

test('each page links to the basket', async (ctx) => {
  const app = await serve(openDb(':memory:'));
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  for (const path of ['/', '/basket']) {
    assert.match(await visitor.page(path), new RegExp(`<a href="/basket">${t.basketTitle}</a>`));
  }
});

test('two visitors have two separate baskets', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const assam = addProduct(db, item({ kind: 'black', name: 'Assam' }));
  const app = await serve(db);
  ctx.after(app.close);
  const anna = new Visitor(app.url);
  const petr = new Visitor(app.url);

  await anna.post('/basket/add', { product: String(sencha), size: '100' });
  await petr.post('/basket/add', { product: String(assam), size: '100' });
  await petr.post('/basket/update', { product: String(sencha), size: '100', quantity: '2' });

  assert.notEqual(anna.cookie, petr.cookie);
  assert.deepEqual([...basketLines(await anna.page('/basket'))], [['Sencha', 1]]);
  assert.deepEqual(
    [...basketLines(await petr.page('/basket'))],
    [['Assam', 1], ['Sencha', 2]],
  );
});

test('the basket page caps the amount at the stock and says so', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({ stock: 3 }));
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);

  await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  const res = await visitor.post('/basket/update', { product: String(sencha), size: '100', quantity: '50' });
  assert.equal(res.headers.get('location'), '/basket?notice=limit');
  const html = await visitor.page('/basket?notice=limit');
  assert.ok(html.includes(t.basketNotice.limit));
  assert.deepEqual([...basketLines(html)], [['Sencha', 3]]);
  assert.match(html, /name="quantity" value="3" min="0" max="3"/);

  for (let i = 0; i < 3; i++) await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  assert.deepEqual([...basketLines(await visitor.page('/basket'))], [['Sencha', 3]]);
});

test('a wrong amount changes nothing', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/add', { product: String(sencha), size: '100' });

  for (const quantity of ['-1', '1.5', 'abc', '', '99999999999999999999']) {
    const res = await visitor.post('/basket/update', { product: String(sencha), size: '100', quantity });
    assert.equal(res.headers.get('location'), '/basket?notice=invalid', quantity);
  }
  assert.ok((await visitor.page('/basket?notice=invalid')).includes(t.basketNotice.invalid));
  assert.deepEqual([...basketLines(await visitor.page('/basket'))], [['Sencha', 1]]);
});

test('a sold-out or hidden product has no button and cannot be added', async (ctx) => {
  const db = openDb(':memory:');
  const soldOut = addProduct(db, item({ name: 'Gunpowder', stock: 0 }));
  const hidden = addProduct(db, item({ name: 'Gyokuro', hidden: true }));
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);

  const store = cards(await visitor.page('/'));
  assert.ok(!(store.get('Gunpowder') ?? '').includes('/basket/add'));

  for (const id of [soldOut, hidden, 9999]) {
    const res = await visitor.post('/basket/add', { product: String(id), size: '100' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/basket?notice=unavailable');
  }
  const html = await visitor.page('/basket?notice=unavailable');
  assert.ok(html.includes(t.basketNotice.unavailable));
  assert.equal(basketLines(html).size, 0);
  assert.ok(!html.includes('Gyokuro'));
});

test('the basket page says which line changed when the stock dropped', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({ stock: 5 }));
  const assam = addProduct(db, item({ kind: 'black', name: 'Assam', stock: 5 }));
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/update', { product: String(sencha), size: '100', quantity: '4' });
  await visitor.post('/basket/add', { product: String(assam), size: '100' });
  assert.deepEqual([...basketLines(await visitor.page('/basket'))], [['Sencha', 4], ['Assam', 1]]);

  setStock(db, sencha, 2);
  setHidden(db, assam, true);
  const html = await visitor.page('/basket');
  assert.deepEqual([...basketLines(html)], [['Sencha', 2]]);
  assert.ok(html.includes(t.basketFix(t.sizedName('Sencha', 100), 2)));
  assert.ok(html.includes(t.basketFix(t.sizedName('Assam', 100), 0)));
});

test('the basket cookie is HttpOnly and holds only a random id', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const app = await serve(db);
  ctx.after(app.close);

  const visitor = new Visitor(app.url);
  const first = await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  const cookies = first.headers.getSetCookie();
  assert.equal(cookies.length, 1);
  const [pair, ...attributes] = cookies[0]!.split(/;\s*/);
  assert.match(pair ?? '', new RegExp(`^${BASKET_COOKIE}=[A-Za-z0-9_-]{22}$`));
  assert.ok(attributes.includes('HttpOnly'));
  assert.ok(attributes.includes('SameSite=Lax'));
  assert.ok(attributes.includes('Path=/'));

  const again = await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  const kept = again.headers.getSetCookie();
  assert.equal(kept.length, 1);
  assert.equal(kept[0]!.split(';')[0], pair, 'a known basket keeps its id');

  // A cookie that is not a basket id gets a new basket.
  const forged = new Visitor(app.url);
  forged.cookie = `${BASKET_COOKIE}=../../etc`;
  const res = await forged.post('/basket/add', { product: String(sencha), size: '100' });
  assert.match(res.headers.getSetCookie()[0] ?? '', new RegExp(`^${BASKET_COOKIE}=[A-Za-z0-9_-]{22};`));
  assert.deepEqual([...basketLines(await forged.page('/basket'))], [['Sencha', 1]]);
});

test('a visitor with no basket sees an empty basket and gets no cookie', async (ctx) => {
  const app = await serve(openDb(':memory:'));
  ctx.after(app.close);
  const res = await fetch(`${app.url}/basket`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.headers.getSetCookie(), []);
  assert.ok((await res.text()).includes(t.basketEmpty));
});

test('product names are escaped in the basket page', async (ctx) => {
  const db = openDb(':memory:');
  const bad = addProduct(db, item({ name: '<b>Čaj</b>' }));
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/add', { product: String(bad), size: '100' });

  const html = await visitor.page('/basket');
  assert.ok(!html.includes('<b>Čaj</b>'));
  assert.ok(html.includes('&lt;b&gt;Čaj&lt;/b&gt;'));
});
