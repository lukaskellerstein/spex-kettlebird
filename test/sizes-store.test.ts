import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIGRATIONS, openDb } from '../src/db.ts';
import { addToBasket, newBasketId, readBasket, setAmount } from '../src/basket.ts';
import { addProduct } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { cards, serve, Visitor } from './helpers.ts';

/** Each size row of a store card: grams, price and stock text, and if it has a button. */
function sizeRows(card: string): { grams: number; price: string; stock: string; button: boolean }[] {
  return [...card.matchAll(/<li class="size" data-grams="(\d+)">([\s\S]*?)<\/li>/g)].map(([, grams, row]) => ({
    grams: Number(grams),
    price: row!.match(/<span class="price">([^<]*)<\/span>/)?.[1] ?? '',
    stock: row!.match(/<span class="stock (?:in|out)">([^<]*)<\/span>/)?.[1] ?? '',
    button: row!.includes('action="/basket/add"') && row!.includes(`name="size" value="${grams}"`),
  }));
}

/** Each line of the basket page: name, size and amount. */
function sizedLines(html: string): [string, string, number][] {
  return [...html.matchAll(/<tr class="line">([\s\S]*?)<\/tr>/g)].map(([, row]) => [
    row!.match(/<td class="name">([^<]*)<\/td>/)?.[1] ?? '',
    row!.match(/<td class="size">([^<]*)<\/td>/)?.[1] ?? '',
    Number(row!.match(/name="quantity" value="(\d+)"/)?.[1]),
  ]);
}

test('the store shows each priced size of a tea, with "Skladem" or "Vyprodáno"', async (ctx) => {
  const db = openDb(':memory:');
  addProduct(db, {
    name: 'Sencha',
    kind: 'green',
    description: '',
    sizes: { 50: { price: 180, stock: 7 }, 100: { price: 320, stock: 0 }, 250: { price: null, stock: 9 } },
  });
  addProduct(db, { name: 'Bez ceny', kind: 'black', description: '', sizes: { 100: { price: null, stock: 5 } } });
  addProduct(db, { name: 'Konvice', kind: 'teaware', description: '', price: 1290, stock: 4 });
  const app = await serve(db);
  ctx.after(app.close);

  const found = cards(await (await fetch(`${app.url}/`)).text());
  assert.deepEqual(sizeRows(found.get('Sencha') ?? ''), [
    { grams: 50, price: t.price(180), stock: t.inStock, button: true },
    { grams: 100, price: t.price(320), stock: t.soldOut, button: false },
  ]);
  assert.ok((found.get('Sencha') ?? '').includes(t.size(50)));
  assert.equal(found.has('Bez ceny'), false, 'a tea with no priced size does not show');
  const pot = found.get('Konvice') ?? '';
  assert.deepEqual(sizeRows(pot), [], 'a teapot has no sizes');
  assert.ok(pot.includes(t.price(1290)) && pot.includes(t.inStock));
});

test('the visitor picks a size; the basket shows the size of each line', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, {
    name: 'Sencha',
    kind: 'green',
    description: '',
    sizes: { 50: { price: 180, stock: 7 }, 250: { price: 720, stock: 2 } },
  });
  const pot = addProduct(db, { name: 'Konvice', kind: 'teaware', description: '', price: 1290, stock: 4 });
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);

  await visitor.post('/basket/add', { product: String(sencha), size: '250' });
  await visitor.post('/basket/add', { product: String(sencha), size: '50' });
  await visitor.post('/basket/add', { product: String(sencha), size: '50' });
  await visitor.post('/basket/add', { product: String(pot) });
  const html = await visitor.page('/basket');
  assert.deepEqual(sizedLines(html), [
    ['Sencha', t.size(250), 1],
    ['Sencha', t.size(50), 2],
    ['Konvice', '', 1],
  ]);
  assert.ok(html.includes(t.price(720)) && html.includes(t.price(360)), 'each size has its own price');

  // One size changes and leaves on its own.
  await visitor.post('/basket/update', { product: String(sencha), size: '50', quantity: '5' });
  await visitor.post('/basket/remove', { product: String(sencha), size: '250' });
  assert.deepEqual(sizedLines(await visitor.page('/basket')), [
    ['Sencha', t.size(50), 5],
    ['Konvice', '', 1],
  ]);
});

test('a tea needs a priced size, and a teapot or cup takes no size', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, { name: 'Sencha', kind: 'green', description: '', price: 320, stock: 5 });
  const pot = addProduct(db, { name: 'Konvice', kind: 'teaware', description: '', price: 1290, stock: 4 });
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);

  for (const form of [
    { product: String(sencha), size: '' },
    { product: String(sencha), size: '50' },
    { product: String(sencha), size: '75' },
    { product: String(pot), size: '100' },
  ]) {
    const res = await visitor.post('/basket/add', form);
    assert.equal(res.headers.get('location'), '/basket?notice=unavailable', JSON.stringify(form));
  }
  assert.deepEqual(sizedLines(await visitor.page('/basket')), []);
});

test('the basket never holds more of a size than the stock of that size', () => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, {
    name: 'Sencha',
    kind: 'green',
    description: '',
    sizes: { 50: { price: 180, stock: 2 }, 100: { price: 320, stock: 9 } },
  });
  const basket = newBasketId();

  assert.equal(addToBasket(db, basket, sencha, 50), 'added');
  assert.equal(addToBasket(db, basket, sencha, 50), 'added');
  assert.equal(addToBasket(db, basket, sencha, 50), 'limit');
  assert.equal(setAmount(db, basket, sencha, 100, 6), 'changed');
  assert.equal(setAmount(db, basket, sencha, 50, 8), 'limit');
  assert.deepEqual(
    readBasket(db, basket).lines.map((l) => [l.grams, l.quantity, l.price]),
    [[50, 2, 180], [100, 6, 320]],
  );

  // The stock of one size drops, and only its line follows.
  db.prepare('UPDATE product_sizes SET stock = 1 WHERE product_id = ? AND grams = 50').run(sencha);
  const { lines, fixes } = readBasket(db, basket);
  assert.deepEqual(lines.map((l) => [l.grams, l.quantity]), [[50, 1], [100, 6]]);
  assert.deepEqual(fixes, [{ name: 'Sencha', grams: 50, now: 1 }]);

  // A size that loses its price leaves the basket.
  db.prepare('UPDATE product_sizes SET price = NULL WHERE product_id = ? AND grams = 100').run(sencha);
  assert.deepEqual(readBasket(db, basket).fixes, [{ name: 'Sencha', grams: 100, now: 0 }]);
});

test('on upgrade, a tea line in a basket becomes its 100 g size', () => {
  const db = openDb(':memory:', MIGRATIONS.slice(0, 12));
  const product = db.prepare("INSERT INTO products (name, kind, price, stock) VALUES (?, ?, ?, ?)");
  const sencha = Number(product.run('Sencha', 'green', 320, 5).lastInsertRowid);
  const pot = Number(product.run('Konvice', 'teaware', 1290, 4).lastInsertRowid);
  const line = db.prepare('INSERT INTO basket_items (basket_id, product_id, quantity) VALUES (?, ?, ?)');
  const basket = 'c'.repeat(22);
  line.run(basket, sencha, 3);
  line.run(basket, pot, 1);
  for (const step of MIGRATIONS.slice(12)) step(db);

  assert.deepEqual(
    readBasket(db, basket).lines.map((l) => [l.name, l.grams, l.quantity, l.price]),
    [['Sencha', 100, 3, 320], ['Konvice', null, 1, 1290]],
  );
});
