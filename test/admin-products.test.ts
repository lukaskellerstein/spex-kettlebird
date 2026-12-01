import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { addProduct, type NewProduct } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { owner, serve, Visitor } from './helpers.ts';

function tea(over: Partial<NewProduct> = {}): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

/** The rows of the back office product list: name, kind, price, stock, and hidden or shown. */
function listRows(html: string): string[][] {
  return [...html.matchAll(/<tr class="product"[\s\S]*?<\/tr>/g)].map(([row]) =>
    [...row.matchAll(/<td(?! class="actions")[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, '').trim()),
  );
}

/** A tea with one price and stock: it is the 100 g size (spec 005, D1). Each size on its own line. */
const teaPrices = (price: number) =>
  [50, 100, 250].map((g) => `${t.size(g)}: ${g === 100 ? t.price(price) : t.admin.noPrice}`).join('');
const teaStocks = (stock: number) => [50, 100, 250].map((g) => `${t.size(g)}: ${g === 100 ? stock : 0}`).join('');

test('the product list shows every product, the hidden ones too, with kind, price, stock and state', async () => {
  const db = openDb(':memory:');
  addProduct(db, tea({ name: 'Assam', kind: 'black', price: 240, stock: 30 }));
  addProduct(db, tea({ name: 'Gunpowder', price: 160, stock: 0, hidden: true }));
  addProduct(db, tea({ name: 'Litinová konvice', kind: 'teaware', price: 1290, stock: 4 }));
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const rows = listRows(await visitor.page('/admin'));
    assert.deepEqual(rows, [
      ['Gunpowder', t.kinds.green, teaPrices(160), teaStocks(0), t.admin.hidden],
      ['Assam', t.kinds.black, teaPrices(240), teaStocks(30), t.admin.shown],
      ['Litinová konvice', t.kinds.teaware, t.price(1290), '4', t.admin.shown],
    ]);
  } finally {
    await close();
  }
});

test('the product list escapes product text', async () => {
  const db = openDb(':memory:');
  addProduct(db, tea({ name: '<script>alert(1)</script>' }));
  const { url, close } = await serve(db);
  try {
    const html = await (await owner(db, url)).page('/admin');
    assert.doesNotMatch(html, /<script>alert/);
    assert.match(html, /&lt;script&gt;/);
  } finally {
    await close();
  }
});

test('an empty store says so in the list', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const html = await (await owner(db, url)).page('/admin');
    assert.equal(listRows(html).length, 0);
    assert.match(html, new RegExp(t.admin.noProducts));
  } finally {
    await close();
  }
});

test('the product list needs sign-in', async () => {
  const db = openDb(':memory:');
  addProduct(db, tea({ name: 'Tajný čaj', hidden: true }));
  const { url, close } = await serve(db);
  try {
    const res = await new Visitor(url).get('/admin');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/sign-in');
    assert.doesNotMatch(await res.text(), /Tajný čaj/);
  } finally {
    await close();
  }
});
