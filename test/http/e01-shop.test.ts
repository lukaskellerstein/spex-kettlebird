import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { seedDevCatalog } from '../../src/catalog/index.ts';
import { escapeHtml } from '../../src/web/kernel/index.ts';
import type { TestApp } from '../harness.ts';
import { insertTestProduct, startTestApp } from '../harness.ts';

const kindOrder = ['green', 'black', 'oolong', 'herbal', 'teaware'];

const apps: TestApp[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

async function start(): Promise<TestApp> {
  const app = await startTestApp();
  apps.push(app);
  return app;
}

async function shopPage(app: TestApp): Promise<string> {
  const res = await app.get('/');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  return res.text();
}

// Each kind's section of the page, keyed by its slug.
function sections(body: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of body.matchAll(/<section id="kind-([a-z]+)">([\s\S]*?)<\/section>/g)) {
    found.set(match[1] ?? '', match[2] ?? '');
  }
  return found;
}

// A listing item: <li><a href="/product/<slug>">Name</a> <span>State</span></li>.
const listItem = /<li><a href="([^"]*)">([^<]*)<\/a> <span>([^<]*)<\/span><\/li>/g;

// The listed products in page order, with their link and stock state (HTML as sent).
function listed(body: string): { href: string; name: string; state: string }[] {
  return [...body.matchAll(listItem)].map((match) => ({ href: match[1] ?? '', name: match[2] ?? '', state: match[3] ?? '' }));
}

// The stock state shown in the list item for this product name, if listed.
function stockState(body: string, name: string): string | undefined {
  return listed(body).find((item) => item.name === escapeHtml(name))?.state;
}

describe('E01 shop listing', () => {
  test('AC 8: the five kinds show in order: green, black, oolong, herbal, teaware', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const body = await shopPage(app);
    const positions = kindOrder.map((slug) => body.indexOf(`id="kind-${slug}"`));
    for (const position of positions) assert.ok(position >= 0);
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    assert.deepEqual([...sections(body).keys()], kindOrder);
    for (const heading of ['Green tea', 'Black tea', 'Oolong tea', 'Herbal tea', 'Teaware']) {
      assert.ok(body.includes(`<h2>${heading}</h2>`), heading);
    }
  });

  test('AC 8: each visible seed product is listed under its own kind and under no other', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const visible = app.db
      .prepare(
        `SELECT p.name, c.slug AS kind FROM products p JOIN categories c ON c.id = p.category_id
          WHERE p.hidden = 0`,
      )
      .all() as { name: string; kind: string }[];
    assert.ok(visible.length >= 5);
    const bySection = sections(await shopPage(app));
    for (const product of visible) {
      for (const [kind, section] of bySection) {
        const isListed = listed(section).some((item) => item.name === escapeHtml(product.name));
        assert.equal(isListed, kind === product.kind, `${product.name} under ${kind}`);
      }
    }
  });

  test('AC 8: products within a kind are listed by name, A to Z', async () => {
    const app = await start();
    insertTestProduct(app.db, { kind: 'oolong', name: 'beta', stock: 1 });
    insertTestProduct(app.db, { kind: 'oolong', name: 'Alpha', stock: 1 });
    insertTestProduct(app.db, { kind: 'oolong', name: 'gamma', stock: 1 });
    // Binary order would put `Beta` before `alpha`: A to Z ignores case.
    insertTestProduct(app.db, { kind: 'herbal', name: 'Beta', stock: 1 });
    insertTestProduct(app.db, { kind: 'herbal', name: 'alpha', stock: 1 });
    const bySection = sections(await shopPage(app));
    const namesIn = (kind: string) => listed(bySection.get(kind) ?? '').map((item) => item.name);
    assert.deepEqual(namesIn('oolong'), ['Alpha', 'beta', 'gamma']);
    assert.deepEqual(namesIn('herbal'), ['alpha', 'Beta']);
  });

  test('AC 9: stock 0 shows out of stock, stock 3 in stock, and a stock change shows on the next load', async () => {
    const app = await start();
    const empty = insertTestProduct(app.db, { kind: 'green', name: 'Empty Sencha', stock: 0 });
    insertTestProduct(app.db, { kind: 'green', name: 'Full Gyokuro', stock: 3 });
    let body = await shopPage(app);
    assert.equal(stockState(body, 'Empty Sencha'), 'Out of stock');
    assert.equal(stockState(body, 'Full Gyokuro'), 'In stock');

    app.db.prepare('UPDATE sellable_units SET stock = 1 WHERE id = ?').run(empty.unitId);
    body = await shopPage(app);
    assert.equal(stockState(body, 'Empty Sencha'), 'In stock');
  });

  test('AC 9: a visible product with no unit is listed as out of stock', async () => {
    const app = await start();
    insertTestProduct(app.db, { kind: 'teaware', name: 'Bare Teapot', stock: null });
    assert.equal(stockState(await shopPage(app), 'Bare Teapot'), 'Out of stock');
  });

  test('AC 9: the seed product whose only unit has stock 0 shows out of stock', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const rows = app.db
      .prepare(
        `SELECT p.name, u.stock FROM products p JOIN sellable_units u ON u.product_id = p.id
          WHERE p.hidden = 0`,
      )
      .all() as { name: string; stock: number }[];
    const body = await shopPage(app);
    assert.ok(rows.some((row) => row.stock === 0));
    for (const row of rows) {
      assert.equal(stockState(body, row.name), row.stock > 0 ? 'In stock' : 'Out of stock', row.name);
    }
  });

  test('AC 10: a hidden seed product appears nowhere in the response and stays in the data file', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const hidden = app.db.prepare('SELECT id, name FROM products WHERE hidden = 1').all() as {
      id: number;
      name: string;
    }[];
    assert.ok(hidden.length >= 1);
    const body = await shopPage(app);
    for (const product of hidden) {
      assert.ok(!body.includes(product.name), `${product.name} absent`);
      assert.ok(!body.includes(escapeHtml(product.name)), `${product.name} absent, escaped`);
      const row = app.db.prepare('SELECT hidden FROM products WHERE id = ?').get(product.id) as { hidden: number };
      assert.equal(row.hidden, 1);
    }
  });

  test('AC 10: a hidden product in stock is still not shown', async () => {
    const app = await start();
    insertTestProduct(app.db, { kind: 'herbal', name: 'Retired Mint & Co', stock: 9, hidden: true });
    insertTestProduct(app.db, { kind: 'herbal', name: 'Lemon Verbena', stock: 9 });
    const body = await shopPage(app);
    assert.ok(!body.includes('Retired Mint'));
    assert.equal(stockState(body, 'Lemon Verbena'), 'In stock');
  });

  test('AC 12: a kind with no visible products answers 200 and the other kinds show as usual', async () => {
    const app = await start();
    insertTestProduct(app.db, { kind: 'green', name: 'Bancha', stock: 4 });
    insertTestProduct(app.db, { kind: 'black', name: 'Keemun', stock: 0 });
    insertTestProduct(app.db, { kind: 'herbal', name: 'Hidden Hibiscus', stock: 4, hidden: true });
    const bySection = sections(await shopPage(app));
    assert.deepEqual([...bySection.keys()], kindOrder);
    assert.match(bySection.get('green') ?? '', /<li><a href="\/product\/[^"]+">Bancha<\/a> <span>In stock<\/span><\/li>/);
    assert.match(bySection.get('black') ?? '', /<li><a href="\/product\/[^"]+">Keemun<\/a> <span>Out of stock<\/span><\/li>/);
    for (const kind of ['oolong', 'herbal', 'teaware']) {
      const section = bySection.get(kind) ?? '';
      assert.ok(section.includes('Nothing here at the moment.'), `${kind} shows the empty-kind line`);
      assert.ok(!section.includes('<li>'), `${kind} lists nothing`);
    }
  });

  test('AC 12: a store with no products at all still answers 200', async () => {
    const app = await start();
    const bySection = sections(await shopPage(app));
    assert.equal(bySection.size, 5);
  });

  test('AC 13: a product name is shown as literal text and never runs', async () => {
    const app = await start();
    const name = '<script>alert(1)</script> & "Tea"';
    insertTestProduct(app.db, { kind: 'black', name, stock: 2 });
    const body = await shopPage(app);
    assert.ok(body.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Tea&quot;'));
    assert.doesNotMatch(body, /<script/i);
    assert.equal(stockState(body, name), 'In stock');
  });

  test('AC 8: / with a query string still serves the listing', async () => {
    const app = await start();
    const res = await app.get('/?x=1');
    assert.equal(res.status, 200);
    assert.ok((await res.text()).includes('id="kind-green"'));
  });

  test('layout: the page is in the shop layout with empty banner and legal-link slots', async () => {
    const app = await start();
    const body = await shopPage(app);
    assert.match(body, /^<!doctype html>\n<html lang="en">/);
    assert.match(body, /<meta charset="utf-8">/);
    assert.match(body, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
    assert.match(body, /<header>\s*<a href="\/">Kettlebird<\/a>\s*<\/header>/);
    assert.match(body, /<footer>\s*<\/footer>/);
    // The one stylesheet, and no other linked resource.
    assert.deepEqual(body.match(/<link [^>]*>/g), ['<link rel="stylesheet" href="/static/shop.css">']);
  });

  test('story 1.2 AC 4: the listing links each visible product to /product/<slug>', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const visible = app.db.prepare('SELECT slug, name FROM products WHERE hidden = 0').all() as {
      slug: string;
      name: string;
    }[];
    const items = listed(await shopPage(app));
    assert.equal(items.length, visible.length);
    for (const product of visible) {
      const item = items.find((candidate) => candidate.name === escapeHtml(product.name));
      assert.equal(item?.href, `/product/${product.slug}`, product.name);
    }
    for (const item of items) assert.match(item.href, /^\/product\/[a-z0-9-]+$/);
  });

  test('story 1.2: names sort in the store locale: Apfel, Ärger, Zebra under de-DE', async () => {
    const app = await start();
    for (const name of ['Zebra', 'Ärger', 'Apfel']) insertTestProduct(app.db, { kind: 'herbal', name, stock: 1 });
    const herbal = sections(await shopPage(app)).get('herbal') ?? '';
    assert.deepEqual(
      listed(herbal).map((item) => item.name),
      ['Apfel', 'Ärger', 'Zebra'],
    );
  });
});
