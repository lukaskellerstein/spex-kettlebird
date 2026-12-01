import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { addProduct, adminProduct, sizesOf } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { cards, csrfOf, owner, serve, Visitor } from './helpers.ts';

async function setup() {
  const db = openDb(':memory:');
  const app = await serve(db);
  const admin = await owner(db, app.url);
  return { db, app, admin };
}

const sizeForm = {
  name: 'Sencha',
  kind: 'green',
  description: 'Svěží.',
  price50: '180',
  stock50: '7',
  price100: '',
  stock100: '4',
  price250: '720',
  stock250: '0',
};

test('an owner sets the price and stock of each size of a tea; a size with no price does not show', async (ctx) => {
  const { db, app, admin } = await setup();
  ctx.after(app.close);

  const page = await admin.page('/admin/products/new');
  for (const name of ['price50', 'stock50', 'price100', 'stock100', 'price250', 'stock250', 'price', 'stock']) {
    assert.match(page, new RegExp(`name="${name}"`), name);
  }
  const res = await admin.post('/admin/products', { csrf: csrfOf(page), ...sizeForm });
  assert.equal(res.status, 303);

  const id = Number(db.prepare('SELECT id FROM products').get()?.id);
  assert.deepEqual(sizesOf(db, id), [
    { grams: 50, price: 180, stock: 7 },
    { grams: 100, price: null, stock: 4 },
    { grams: 250, price: 720, stock: 0 },
  ]);
  const card = cards(await new Visitor(app.url).page('/')).get('Sencha') ?? '';
  assert.ok(card.includes(t.size(50)) && card.includes(t.size(250)));
  assert.ok(!card.includes(t.size(100)), 'the 100 g size has no price, so it does not show');

  // The form shows what is saved, and a change of one size keeps the others.
  const edit = await admin.page(`/admin/products/${id}`);
  assert.match(edit, /name="price50" value="180"/);
  assert.match(edit, /name="price100" value=""/);
  await admin.post(`/admin/products/${id}`, { csrf: csrfOf(edit), ...sizeForm, price100: '320', stock250: '3' });
  assert.deepEqual(sizesOf(db, id), [
    { grams: 50, price: 180, stock: 7 },
    { grams: 100, price: 320, stock: 4 },
    { grams: 250, price: 720, stock: 3 },
  ]);
});

test('a wrong price or stock of a size shows a message and saves nothing', async (ctx) => {
  const { db, app, admin } = await setup();
  ctx.after(app.close);
  for (const [over, message] of [
    [{ price50: '-1' }, t.admin.errors.priceWrong],
    [{ price250: '12,5' }, t.admin.errors.priceWrong],
    [{ stock100: 'hodně' }, t.admin.errors.stockWrong],
  ] as const) {
    const page = await admin.page('/admin/products/new');
    const res = await admin.post('/admin/products', { csrf: csrfOf(page), ...sizeForm, ...over });
    assert.equal(res.status, 422, JSON.stringify(over));
    assert.ok((await res.text()).includes(message));
  }
  assert.equal(Number(db.prepare('SELECT count(*) AS n FROM products').get()?.n), 0);
});

test('a teapot or cup keeps one price and one stock field', async (ctx) => {
  const { db, app, admin } = await setup();
  ctx.after(app.close);
  const page = await admin.page('/admin/products/new');
  const res = await admin.post('/admin/products', {
    csrf: csrfOf(page),
    name: 'Konvice',
    kind: 'teaware',
    description: '',
    price: '1290',
    stock: '4',
    price50: '99',
  });
  assert.equal(res.status, 303);
  const id = Number(db.prepare('SELECT id FROM products').get()?.id);
  const pot = adminProduct(db, id)!;
  assert.deepEqual([pot.price, pot.stock, pot.sizes], [1290, 4, []]);

  const edit = await admin.page(`/admin/products/${id}`);
  assert.match(edit, /name="price" value="1290"/);
  assert.match(edit, /name="stock" value="4"/);
  const empty = await admin.post(`/admin/products/${id}`, { csrf: csrfOf(edit), name: 'Konvice', kind: 'teaware', description: '', price: '', stock: '4' });
  assert.equal(empty.status, 422, 'a teapot needs its price');
});

test('the product list shows the stock of each size', async (ctx) => {
  const { db, app, admin } = await setup();
  ctx.after(app.close);
  addProduct(db, { name: 'Sencha', kind: 'green', description: '', sizes: { 50: { price: 180, stock: 7 }, 250: { price: null, stock: 2 } } });
  const list = await admin.page('/admin');
  const row = list.match(/<tr class="product">[\s\S]*?<\/tr>/)?.[0] ?? '';
  assert.ok(row.includes(`${t.size(50)}: 7<br>${t.size(100)}: 0<br>${t.size(250)}: 2`), row);
  assert.ok(row.includes(`${t.size(50)}: ${t.price(180)}`) && row.includes(`${t.size(250)}: ${t.admin.noPrice}`));
});
