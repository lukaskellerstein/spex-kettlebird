import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { addProduct, allProducts, type NewProduct } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { cards, csrfOf, owner, serve, Visitor } from './helpers.ts';

function tea(over: Partial<NewProduct> = {}): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

const goodForm = { name: 'Tie Guan Yin', kind: 'teaware', description: 'Květinový oolong.', price: '360', stock: '15' };

async function setup() {
  const db = openDb(':memory:');
  const server = await serve(db);
  const admin = await owner(db, server.url);
  return { db, admin, ...server };
}

/** The value of one input or the text of one textarea of a form page. */
function field(html: string, name: string): string | undefined {
  return (
    html.match(new RegExp(`<input[^>]*name="${name}"[^>]*value="([^"]*)"`))?.[1] ??
    html.match(new RegExp(`<textarea[^>]*name="${name}"[^>]*>([\\s\\S]*?)</textarea>`))?.[1] ??
    html.match(new RegExp(`<select[^>]*name="${name}"[\\s\\S]*?<option value="([^"]*)" selected`))?.[1]
  );
}

test('an owner adds a product with name, kind, short text, price and stock, and it shows on the store at once', async () => {
  const { db, admin, url, close } = await setup();
  try {
    const list = await admin.page('/admin');
    assert.match(list, /href="\/admin\/products\/new"/);
    const form = await admin.page('/admin/products/new');
    for (const name of ['name', 'kind', 'description', 'price', 'stock']) {
      assert.match(form, new RegExp(`name="${name}"`), name);
    }
    const res = await admin.post('/admin/products', { csrf: csrfOf(form), ...goodForm });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin');

    const [saved] = allProducts(db);
    assert.deepEqual(
      { ...saved, id: 0 },
      { id: 0, name: 'Tie Guan Yin', kind: 'teaware', description: 'Květinový oolong.', price: 360, stock: 15, hasPhoto: false, photoVersion: 1, hidden: false, sizes: [] },
    );
    const card = cards(await new Visitor(url).page('/')).get('Tie Guan Yin') ?? '';
    assert.match(card, /Květinový oolong\./);
    assert.match(card, new RegExp(t.price(360)));
    assert.match(card, new RegExp(t.inStock));
  } finally {
    await close();
  }
});

test('an owner changes the name, kind, text, price and stock later, and the store shows it at once', async () => {
  const { db, admin, url, close } = await setup();
  try {
    const id = addProduct(db, tea());
    const list = await admin.page('/admin');
    assert.match(list, new RegExp(`href="/admin/products/${id}"`));

    const form = await admin.page(`/admin/products/${id}`);
    assert.equal(field(form, 'name'), 'Sencha');
    assert.equal(field(form, 'kind'), 'green');
    assert.equal(field(form, 'description'), 'Svěží japonský čaj.');
    assert.equal(field(form, 'price100'), '320');
    assert.equal(field(form, 'stock100'), '5');

    const res = await admin.post(`/admin/products/${id}`, {
      csrf: csrfOf(form),
      name: 'Sencha Kagoshima',
      kind: 'teaware',
      description: 'Teď jako černý čaj.',
      price: '350',
      stock: '0',
    });
    assert.equal(res.status, 303);

    const store = await new Visitor(url).page('/');
    const card = cards(store).get('Sencha Kagoshima') ?? '';
    assert.match(card, /Teď jako černý čaj\./);
    assert.match(card, new RegExp(t.price(350)));
    assert.match(card, new RegExp(t.soldOut));
    assert.match(store, new RegExp(`<section class="kind" id="teaware">[\\s\\S]*Sencha Kagoshima`));
    assert.equal(allProducts(db).length, 1);
  } finally {
    await close();
  }
});

test('a missing name, an unknown kind, or a negative price or stock shows a message and saves nothing', async () => {
  const { db, admin, close } = await setup();
  try {
    const id = addProduct(db, tea());
    const before = allProducts(db);
    const cases: [Record<string, string>, string][] = [
      [{ name: '  ' }, t.admin.errors.nameMissing],
      [{ kind: 'coffee' }, t.admin.errors.kindUnknown],
      [{ price: '-1' }, t.admin.errors.priceWrong],
      [{ price: '12,5' }, t.admin.errors.priceWrong],
      [{ price: '' }, t.admin.errors.priceWrong],
      [{ stock: '-3' }, t.admin.errors.stockWrong],
      [{ stock: 'hodně' }, t.admin.errors.stockWrong],
      [{ description: 'x'.repeat(1001) }, t.admin.errors.tooLong],
    ];
    for (const [change, message] of cases) {
      for (const path of ['/admin/products', `/admin/products/${id}`]) {
        const form = await admin.page('/admin/products/new');
        const res = await admin.post(path, { csrf: csrfOf(form), ...goodForm, ...change });
        assert.equal(res.status, 422, `${path} ${JSON.stringify(change)}`);
        const html = await res.text();
        assert.ok(html.includes(message), `${path} ${JSON.stringify(change)} shows: ${message}`);
        assert.equal(field(html, 'name'), (change.name ?? goodForm.name).trim() === '' ? '' : change.name ?? goodForm.name);
      }
    }
    assert.deepEqual(allProducts(db), before);
  } finally {
    await close();
  }
});

test('an unknown product gives 404, and a form with no CSRF token saves nothing', async () => {
  const { db, admin, close } = await setup();
  try {
    assert.equal((await admin.get('/admin/products/999')).status, 404);
    const form = await admin.page('/admin/products/new');
    assert.equal((await admin.post('/admin/products/999', { csrf: csrfOf(form), ...goodForm })).status, 404);
    assert.equal((await admin.post('/admin/products', goodForm)).status, 403);
    assert.equal(allProducts(db).length, 0);
  } finally {
    await close();
  }
});

test('product text is escaped in the form', async () => {
  const { db, admin, close } = await setup();
  try {
    const id = addProduct(db, tea({ name: '"><script>alert(1)</script>', description: '</textarea><script>x</script>' }));
    const form = await admin.page(`/admin/products/${id}`);
    assert.doesNotMatch(form, /<script>/);
  } finally {
    await close();
  }
});
