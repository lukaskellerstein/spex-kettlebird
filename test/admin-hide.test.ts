import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { addProduct, type NewProduct } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { basketLines, cards, csrfOf, goodAddress, owner, serve, Visitor } from './helpers.ts';

const png = { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]), type: 'image/png' };

function tea(over: Partial<NewProduct> = {}): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

async function setup() {
  const db = openDb(':memory:');
  const sencha = addProduct(db, tea({ photo: png }));
  const assam = addProduct(db, tea({ name: 'Assam', kind: 'black', price: 240 }));
  const server = await serve(db);
  const admin = await owner(db, server.url);
  /** Presses the hide or show button of a product in the list, as the owner. */
  const press = async (action: 'hide' | 'show', id: number) => {
    const list = await admin.page('/admin');
    return admin.post(`/admin/products/${id}/${action}`, { csrf: csrfOf(list) });
  };
  return { db, sencha, assam, admin, press, ...server };
}

test('hide takes the product off the store page at once, and the list still shows it as hidden', async () => {
  const { sencha, admin, press, url, close } = await setup();
  try {
    const res = await press('hide', sencha);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin');

    const store = cards(await new Visitor(url).page('/'));
    assert.deepEqual([...store.keys()], ['Assam']);
    assert.equal((await fetch(`${url}/photos/${sencha}`)).status, 404);

    const list = await admin.page('/admin');
    const row = list.match(/<tr class="product"[\s\S]*?Sencha[\s\S]*?<\/tr>/)?.[0] ?? '';
    assert.match(row, new RegExp(`<td>${t.admin.hidden}</td>`));
    assert.match(row, new RegExp(t.admin.show));
  } finally {
    await close();
  }
});

test('a hidden product cannot go into a basket', async () => {
  const { sencha, press, url, close } = await setup();
  try {
    await press('hide', sencha);
    const visitor = new Visitor(url);
    const res = await visitor.post('/basket/add', { product: String(sencha), size: '100' });
    assert.equal(res.headers.get('location'), '/basket?notice=unavailable');
    assert.equal(basketLines(await visitor.page('/basket')).size, 0);
  } finally {
    await close();
  }
});

test('a basket that holds a product hidden later cannot start payment', async () => {
  const { db, sencha, assam, press, payment, url, close } = await setup();
  try {
    const only = new Visitor(url);
    await only.post('/basket/add', { product: String(sencha), size: '100' });
    const mixed = new Visitor(url);
    await mixed.post('/basket/add', { product: String(sencha), size: '100' });
    await mixed.post('/basket/add', { product: String(assam), size: '100' });

    await press('hide', sencha);

    for (const visitor of [only, mixed]) {
      const res = await visitor.post('/checkout', goodAddress);
      assert.notEqual(res.headers.get('location')?.startsWith('/fake-pay'), true);
      assert.notEqual(res.status, 303);
    }
    assert.equal(payment.started, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM orders').get()?.n, 0);
    assert.deepEqual([...basketLines(await mixed.page('/basket')).keys()], ['Assam']);
  } finally {
    await close();
  }
});

test('show puts the product back on the store page', async () => {
  const { sencha, press, url, close } = await setup();
  try {
    await press('hide', sencha);
    const res = await press('show', sencha);
    assert.equal(res.status, 303);
    const store = cards(await new Visitor(url).page('/'));
    assert.deepEqual([...store.keys()].sort(), ['Assam', 'Sencha']);
    assert.equal((await fetch(`${url}/photos/${sencha}`)).status, 200);
  } finally {
    await close();
  }
});

test('hide with no CSRF token changes nothing, and an unknown product gives 404', async () => {
  const { sencha, admin, url, close } = await setup();
  try {
    const res = await admin.post(`/admin/products/${sencha}/hide`, {});
    assert.equal(res.status, 403);
    assert.ok(cards(await new Visitor(url).page('/')).has('Sencha'));

    const list = await admin.page('/admin');
    const missing = await admin.post('/admin/products/999/hide', { csrf: csrfOf(list) });
    assert.equal(missing.status, 404);
  } finally {
    await close();
  }
});
