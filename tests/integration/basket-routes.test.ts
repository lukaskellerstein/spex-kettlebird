// The basket JSON routes (002 contracts/http-routes.md), on a temp database.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../../src/web/app.ts';
import {
  basketSamples,
  checkJsonHeaders,
  failingStore,
  type Line,
  postJson,
} from '../fixtures/basket.ts';
import { openTempStore } from '../fixtures/sample-sets.ts';

const NBSP = String.fromCharCode(0xa0);

describe('POST /basket/add', () => {
  let temp: Awaited<ReturnType<typeof openTempStore>>;
  let ids: Record<string, number>;
  before(async () => {
    temp = await openTempStore(basketSamples);
    ids = Object.fromEntries(temp.store.listProducts().map((p) => [p.name, p.id]));
  });
  after(() => temp.cleanup());

  const add = (lines: Line[], productId: number) =>
    postJson(temp.app, '/basket/add', { lines, productId });
  const line = (name: string, amount: number, stored = name): Line => ({
    id: ids[name] ?? 0,
    amount,
    name: stored,
  });

  it('added: a new line at the end, with the note', async () => {
    const res = await add([line('Sencha', 2)], ids['Cast-iron teapot'] ?? 0);
    assert.equal(res.status, 200);
    checkJsonHeaders(res);
    assert.deepEqual(await res.json(), {
      result: 'added',
      lines: [line('Sencha', 2), line('Cast-iron teapot', 1)],
      count: 3,
      note: 'Cast-iron teapot is in your basket',
    });
  });

  it('added: +1 on the line that is there', async () => {
    const body = await (await add([line('Sencha', 1)], ids.Sencha ?? 0)).json();
    assert.equal(body.result, 'added');
    assert.deepEqual(body.lines, [line('Sencha', 2)]);
    assert.equal(body.count, 2);
  });

  it('at-limit: the basket already holds all the stock', async () => {
    const lines = [line('Yixing clay teapot', 1)];
    const body = await (await add(lines, ids['Yixing clay teapot'] ?? 0)).json();
    assert.deepEqual(body, {
      result: 'at-limit',
      lines,
      count: 1,
      note: 'We do not have more of this in stock',
    });
  });

  it('out-of-stock: lines not changed', async () => {
    const lines = [line('Sencha', 1)];
    const body = await (await add(lines, ids.Gyokuro ?? 0)).json();
    assert.deepEqual(body, { result: 'out-of-stock', lines, count: 1, note: 'Out of stock' });
  });

  it('unknown: lines not changed', async () => {
    const lines = [line('Sencha', 1)];
    const body = await (await add(lines, 9999)).json();
    assert.deepEqual(body, {
      result: 'unknown',
      lines,
      count: 1,
      note: 'This product is no longer in the store',
    });
  });

  it('a stored name that differs gets the name of now', async () => {
    const body = await (await add([line('Sencha', 1, 'Old Sencha')], ids.Gyokuro ?? 0)).json();
    assert.deepEqual(body.lines, [line('Sencha', 1)]);
  });

  it('415 when the type is not application/json', async () => {
    const res = await temp.app.request('/basket/add', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ lines: [], productId: 1 }),
    });
    assert.equal(res.status, 415);
    checkJsonHeaders(res);
    assert.deepEqual(await res.json(), { error: 'bad-request' });
  });

  it('415 with no type at all', async () => {
    const res = await temp.app.request('/basket/add', { method: 'POST', body: '{}' });
    assert.equal(res.status, 415);
  });

  it('accepts a charset in the type', async () => {
    const res = await postJson(
      temp.app,
      '/basket/add',
      { lines: [], productId: ids.Sencha },
      { 'Content-Type': 'application/json; charset=utf-8' },
    );
    assert.equal(res.status, 200);
  });

  it('413 for a body over 16 KB', async () => {
    const res = await postJson(temp.app, '/basket/add', {
      lines: [],
      productId: 1,
      pad: 'x'.repeat(17 * 1024),
    });
    assert.equal(res.status, 413);
    checkJsonHeaders(res);
    assert.deepEqual(await res.json(), { error: 'bad-request' });
  });

  const bad: [string, unknown][] = [
    ['not JSON', '{lines:'],
    ['no lines', { productId: 1 }],
    [
      '201 lines',
      {
        lines: Array.from({ length: 201 }, (_, i) => ({ id: i + 1, amount: 1, name: 'x' })),
        productId: 1,
      },
    ],
    ['a bad productId', { lines: [], productId: '1' }],
    ['no productId', { lines: [] }],
  ];
  for (const [label, body] of bad) {
    it(`400 for ${label}`, async () => {
      const res = await postJson(temp.app, '/basket/add', body);
      assert.equal(res.status, 400);
      checkJsonHeaders(res);
      assert.deepEqual(await res.json(), { error: 'bad-request' });
    });
  }

  it('GET /basket/add is 404', async () => {
    assert.equal((await temp.app.request('/basket/add')).status, 404);
  });
});

describe('POST /basket/view', () => {
  let temp: Awaited<ReturnType<typeof openTempStore>>;
  let ids: Record<string, number>;
  // Each test gets a fresh store, because some tests change rows with SQL.
  beforeEach(async () => {
    temp = await openTempStore(basketSamples);
    ids = Object.fromEntries(temp.store.listProducts().map((p) => [p.name, p.id]));
  });
  afterEach(() => temp.cleanup());

  const view = async (lines: unknown[]) => {
    const res = await postJson(temp.app, '/basket/view', { lines });
    assert.equal(res.status, 200);
    checkJsonHeaders(res);
    return (await res.json()) as { lines: Line[]; count: number; html: string };
  };
  const line = (name: string, amount: number, stored = name): Line => ({
    id: ids[name] ?? 0,
    amount,
    name: stored,
  });

  it('story 2 numbers: 378 Kč, 1 290 Kč, total 1 668 Kč', async () => {
    const body = await view([line('Sencha', 2), line('Cast-iron teapot', 1)]);
    assert.deepEqual(body.lines, [line('Sencha', 2), line('Cast-iron teapot', 1)]);
    assert.equal(body.count, 3);
    assert.ok(body.html.includes(`<p class="line-price">378${NBSP}Kč</p>`));
    assert.ok(body.html.includes(`<p class="line-price">1${NBSP}290${NBSP}Kč</p>`));
    assert.ok(body.html.includes(`<span class="total-price">1${NBSP}668${NBSP}Kč</span>`));
    assert.ok(body.html.startsWith('<div class="basket">'));
  });

  it('gives the names of now', async () => {
    const body = await view([line('Sencha', 1, 'Old name')]);
    assert.deepEqual(body.lines, [line('Sencha', 1)]);
  });

  it('shows the price of now after a price change (FR-012)', async () => {
    temp.db.prepare('UPDATE product SET price_czk = 200 WHERE id = ?').run(ids.Sencha ?? 0);
    const body = await view([line('Sencha', 2)]);
    assert.ok(body.html.includes(`<p class="line-price">400${NBSP}Kč</p>`));
  });

  it('a product made out of stock stays, out of the total (FR-026)', async () => {
    temp.db.prepare('UPDATE product SET stock = 0 WHERE id = ?').run(ids.Sencha ?? 0);
    const body = await view([line('Sencha', 2), line('Cast-iron teapot', 1)]);
    assert.deepEqual(body.lines, [line('Sencha', 2), line('Cast-iron teapot', 1)]);
    assert.equal(body.count, 3);
    assert.ok(body.html.includes('basket-line out-of-stock'));
    assert.ok(body.html.includes(`<span class="total-price">1${NBSP}290${NBSP}Kč</span>`));
  });

  it('a stock lowered below the amount lowers the amount, with the note (FR-027)', async () => {
    temp.db.prepare('UPDATE product SET stock = 2 WHERE id = ?').run(ids.Sencha ?? 0);
    const body = await view([line('Sencha', 5)]);
    assert.deepEqual(body.lines, [line('Sencha', 2)]);
    assert.equal(body.count, 2);
    assert.ok(body.html.includes('We do not have more of this in stock'));
  });

  it('a deleted row is dropped and named (FR-028)', async () => {
    temp.db.prepare('DELETE FROM product WHERE id = ?').run(ids.Sencha ?? 0);
    const body = await view([line('Sencha', 2), line('Cast-iron teapot', 1)]);
    assert.deepEqual(body.lines, [line('Cast-iron teapot', 1)]);
    assert.equal(body.count, 1);
    assert.ok(
      body.html.includes(
        '<p class="dropped">Sencha is no longer in the store, so we took it out of your basket.</p>',
      ),
    );
  });

  it('an empty basket', async () => {
    const body = await view([]);
    assert.deepEqual(body, {
      lines: [],
      count: 0,
      html: '<p class="empty">Your basket is empty</p>',
    });
  });

  it('the same errors as /basket/add', async () => {
    const text = await temp.app.request('/basket/view', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: '{"lines":[]}',
    });
    assert.equal(text.status, 415);
    for (const body of ['nope', { nolines: [] }, { lines: Array(201).fill(line('Sencha', 1)) }]) {
      const res = await postJson(temp.app, '/basket/view', body);
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { error: 'bad-request' });
    }
    const big = await postJson(temp.app, '/basket/view', { lines: [], pad: 'x'.repeat(17_000) });
    assert.equal(big.status, 413);
  });

  it('GET /basket/view is 404', async () => {
    assert.equal((await temp.app.request('/basket/view')).status, 404);
  });
});

describe('no stock count, no cookie, no new data (001 FR-011, 002 FR-025)', () => {
  it('no answer holds a stock number, a max attribute, or a data-stock attribute', async (t) => {
    const temp = await openTempStore(basketSamples);
    t.after(temp.cleanup);
    const tablesBefore = temp.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row.name);

    // A rare stock number for each product, so a leak is easy to find.
    const products = temp.store.listProducts();
    const rare = products.map((_, i) => 7331 + i * 101);
    products.forEach((p, i) => {
      temp.db.prepare('UPDATE product SET stock = ? WHERE id = ?').run(rare[i] ?? 0, p.id);
    });

    const answers: Response[] = [await temp.app.request('/'), await temp.app.request('/basket')];
    const lines = products.map((p) => ({ id: p.id, amount: 999, name: p.name }));
    for (const p of products) {
      answers.push(await postJson(temp.app, '/basket/add', { lines: [], productId: p.id }));
      answers.push(await postJson(temp.app, '/basket/add', { lines, productId: p.id }));
    }
    answers.push(await postJson(temp.app, '/basket/view', { lines }));
    answers.push(await postJson(temp.app, '/basket/view', { lines: [] }));

    for (const res of answers) {
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Set-Cookie'), null);
      const text = await res.text();
      for (const n of rare) assert.ok(!text.includes(String(n)), `stock ${n} leaked`);
      assert.ok(!text.includes('max='));
      assert.ok(!text.includes('data-stock'));
      assert.ok(!/"stock"/.test(text));
    }

    assert.equal(temp.db.prepare('PRAGMA user_version').get()?.user_version, 1);
    const tablesAfter = temp.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row.name);
    assert.deepEqual(tablesAfter, tablesBefore);
  });
});

describe('basket routes when the store cannot read its data', () => {
  for (const path of ['/basket/add', '/basket/view']) {
    it(`${path} answers 503 closed, and logs the error`, async (t) => {
      const errors: unknown[] = [];
      t.mock.method(console, 'error', (...args: unknown[]) => {
        errors.push(...args);
      });
      const res = await postJson(createApp({ store: failingStore }), path, {
        lines: [],
        productId: 1,
      });
      assert.equal(res.status, 503);
      checkJsonHeaders(res);
      const text = await res.text();
      assert.deepEqual(JSON.parse(text), { error: 'closed' });
      assert.ok(!text.includes('SQLITE'));
      assert.ok(
        errors.includes('The store could not read its data for a page. Details for a developer:'),
      );
      assert.ok(errors.some((e) => e instanceof Error && e.message.includes('SQLITE_IOERR')));
    });
  }
});
