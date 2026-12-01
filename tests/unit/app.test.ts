import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../src/app.ts';
import { insertProducts } from '../../src/catalog.ts';
import type { NewProduct } from '../../src/catalog.ts';
import { migrate, openDatabase } from '../../src/db.ts';
import { priceLine } from '../../src/views/catalog-page.ts';

const NBSP = ' ';

function tea(overrides: Partial<NewProduct> = {}): NewProduct {
  return {
    slug: 'sencha-kagoshima',
    kind: 'green',
    name: 'Sencha Kagoshima',
    description: 'Svěží a travnatá, z jihu Japonska.',
    priceHalere: 22000,
    packGrams: 100,
    stock: 12,
    ...overrides,
  };
}

function setup(products: NewProduct[] = []) {
  const db = openDatabase(':memory:');
  migrate(db);
  insertProducts(db, products);
  const photosDir = mkdtempSync(join(tmpdir(), 'kettlebird-photos-'));
  const app = createApp({ db, photosDir, publicDir: 'public' });
  return { app, photosDir };
}

async function page(products: NewProduct[]): Promise<string> {
  const res = await setup(products).app.request('/');
  assert.equal(res.status, 200);
  return res.text();
}

test('priceLine', () => {
  assert.equal(priceLine({ priceHalere: 22000, packGrams: 100 }), `100${NBSP}g · 220${NBSP}Kč`);
  assert.equal(priceLine({ priceHalere: 129000, packGrams: null }), `1${NBSP}290${NBSP}Kč`);
});

test('the page escapes product text', async () => {
  const body = await page([tea({ name: '<b>Test</b>', description: 'a & b' })]);
  assert.ok(body.includes('&lt;b&gt;Test&lt;/b&gt;'));
  assert.ok(body.includes('a &amp; b'));
  assert.ok(!body.includes('<b>Test</b>'));
});

test('the page is Czech', async () => {
  const body = await page([tea()]);
  assert.ok(body.includes('<html lang="cs">'));
});

test('an empty store says so', async () => {
  const body = await page([]);
  assert.ok(body.includes('Zatím tu nic není.'));
  assert.ok(!body.includes('<nav'));
  assert.ok(!body.includes('<h2'));
});

test('only groups with items show', async () => {
  const body = await page([tea()]);
  assert.equal(body.match(/<h2/g)?.length, 1);
  assert.ok(body.includes('Zelené čaje'));
  assert.equal(body.match(/href="#/g)?.length, 1);
  assert.ok(body.includes('href="#zelene"'));
});

test('out of stock is marked', async () => {
  const body = await page([
    tea({ slug: 'gyokuro', name: 'Gyokuro', stock: 0 }),
    tea({ slug: 'gunpowder', name: 'Gunpowder', stock: 1 }),
  ]);
  const card = (slug: string) => {
    const at = body.indexOf(`id="${slug}"`);
    assert.ok(at > 0, `card ${slug} is on the page`);
    return body.slice(body.lastIndexOf('<article', at), body.indexOf('</article>', at));
  };
  assert.match(card('gyokuro'), /is-out-of-stock/);
  assert.match(card('gyokuro'), /Není skladem/);
  assert.doesNotMatch(card('gunpowder'), /is-out-of-stock/);
  assert.match(card('gunpowder'), />Skladem</);
});

test('photos are served from the photos folder', async () => {
  const { app, photosDir } = setup();
  writeFileSync(join(photosDir, 'x.jpg'), 'jpeg bytes');
  const res = await app.request('/photos/x.jpg');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
});

// The owners swap a photo and reload the page. The browser must ask again,
// not show the old drawing from its cache.
test('photos are never served from a stale browser cache', async () => {
  const { app, photosDir } = setup();
  writeFileSync(join(photosDir, 'x.jpg'), 'jpeg bytes');
  const res = await app.request('/photos/x.jpg');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
});

test('the photo route stays in its folder', async () => {
  const { app, photosDir } = setup();
  writeFileSync(join(photosDir, '..', 'kettlebird.db'), 'secret');
  for (const path of ['/photos/../kettlebird.db', '/photos/%2e%2e/kettlebird.db']) {
    const res = await app.request(path);
    assert.equal(res.status, 404, path);
  }
});

test('unknown paths give the Czech 404 page', async () => {
  const res = await setup().app.request('/nope');
  assert.equal(res.status, 404);
  const body = await res.text();
  assert.ok(body.includes('Stránka nenalezena'));
  assert.ok(body.includes('href="/"'));
});

test('the stylesheet is served', async () => {
  const res = await setup().app.request('/styles.css');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /^text\/css/);
});
