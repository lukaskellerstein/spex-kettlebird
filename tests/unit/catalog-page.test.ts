// Spec store-catalog, on the HTML: Catalog page at the store address; What each
// product shows; Product photo; Price in Czech crowns; Stock status; Product
// text shows as plain text; No products at all; nothing from another host.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readCatalog } from '../../src/catalog.ts';
import { migrate } from '../../src/db/migrations.ts';
import { renderCatalogPage } from '../../src/pages/catalog.ts';
import { knownKinds, loadSeed, readSeed } from '../../src/seed.ts';
import { TEST_SEED } from '../helpers.ts';

const NBSP = ' ';

function pageFor(change?: (db: DatabaseSync) => void): string {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  loadSeed(db, readSeed(TEST_SEED, knownKinds(db)));
  change?.(db);
  const page = renderCatalogPage(readCatalog(db));
  db.close();
  return page;
}

/** The HTML of one product card, found by its name. */
function card(page: string, name: string): string {
  const cards = page.split('<article').slice(1);
  const found = cards.find((c) => c.includes(`>${name}</h3>`));
  assert.ok(found, `no card for ${name}`);
  return found;
}

test('the page title and the main heading say Kettlebird', () => {
  const page = pageFor();
  assert.match(page, /<title>Kettlebird[^<]*<\/title>/);
  assert.match(page, /<h1>Kettlebird<\/h1>/);
  assert.equal(page.match(/<h1/g)?.length, 1);
});

test('a product card shows photo, name, text, price and stock status', () => {
  const sencha = card(pageFor(), 'sencha');
  assert.match(sencha, /<img class="product-photo" src="\/photos\/\d+" alt="sencha"/);
  assert.match(sencha, /width="400" height="300" loading="lazy"/);
  assert.ok(sencha.includes('A fresh, grassy green tea from Japan.'));
  assert.ok(sencha.includes(`<span class="price">189${NBSP}Kč</span>`));
  assert.ok(sencha.includes('>In stock</span>'));
});

test('a price of 1000 crowns or more has a no-break space between the thousands', () => {
  assert.ok(card(pageFor(), 'Clay teapot').includes(`<span class="price">1${NBSP}290${NBSP}Kč</span>`));
});

test('a product with no stock shows "Out of stock"', () => {
  const gyokuro = card(pageFor(), 'Gyokuro');
  assert.ok(gyokuro.includes('>Out of stock</span>'));
  assert.ok(!gyokuro.includes('>In stock<'));
  assert.match(gyokuro, /class="product product-out"/);
});

test('the stock count is never in the HTML', () => {
  const page = pageFor((db) => db.exec(`UPDATE products SET stock = 7777 WHERE name = 'sencha'`));
  assert.ok(!page.includes('7777'));
});

test('a product with no photo shows the placeholder, with the name as alt text', () => {
  assert.match(card(pageFor(), 'Clay teapot'), /<img class="product-photo" src="\/static\/placeholder\.svg" alt="Clay teapot"/);
});

test('markup in a product text shows as written', () => {
  const page = pageFor();
  assert.ok(page.includes('&lt;b&gt;Bold&lt;/b&gt; &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!page.includes('<script'));
  assert.ok(!page.includes('<b>Bold'));
});

test('markup in a product name shows as written too', () => {
  const page = pageFor((db) => db.exec(`UPDATE products SET name = '<i>x</i>"' WHERE name = 'sencha'`));
  assert.ok(page.includes('alt="&lt;i&gt;x&lt;/i&gt;&quot;"'));
  assert.ok(!page.includes('<i>x'));
});

test('an empty store says "No products yet." and has no group headings', () => {
  const page = pageFor((db) => db.exec('DELETE FROM products'));
  assert.ok(page.includes('No products yet.'));
  assert.ok(!page.includes('<h2'));
});

test('the page loads nothing from another host', () => {
  const page = pageFor();
  assert.ok(!/https?:\/\//.test(page));
  assert.ok(!/(src|href)="\/\//.test(page));
  assert.ok(page.includes('<link rel="stylesheet" href="/static/styles.css">'));
  assert.ok(!page.includes('<script'));
});
