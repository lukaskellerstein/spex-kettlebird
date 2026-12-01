// Spec basket, on the HTML: Add to basket from the catalog (the button); Out of
// stock products stay out of the basket (no button); Basket amount on the
// catalog; Basket link in the header; Basket page lists the products; Basket
// total; Empty basket page; Amount not above the stock (no `max`, the message).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readBasket, summarize, type BasketLine, type BasketView } from '../../src/basket.ts';
import { readCatalog } from '../../src/catalog.ts';
import { migrate } from '../../src/db/migrations.ts';
import { renderBasketPage } from '../../src/pages/basket.ts';
import { renderCatalogPage } from '../../src/pages/catalog.ts';
import { knownKinds, loadSeed, readSeed } from '../../src/seed.ts';
import { TEST_SEED } from '../helpers.ts';

const NBSP = ' ';

function seededDb(t: { after: (fn: () => void) => void }): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  loadSeed(db, readSeed(TEST_SEED, knownKinds(db)));
  t.after(() => db.close());
  return db;
}

function idOf(db: DatabaseSync, name: string): number {
  return (db.prepare('SELECT id FROM products WHERE name = ?').get(name) as { id: number }).id;
}

function catalogPage(db: DatabaseSync, lines: BasketLine[] = []): string {
  return renderCatalogPage(readCatalog(db), summarize(readBasket(db, lines)));
}

/** The HTML of one catalog card, found by its name. */
function card(page: string, name: string): string {
  const found = page.split('<article').slice(1).find((c) => c.includes(`>${name}</h3>`));
  assert.ok(found, `no card for ${name}`);
  return found;
}

/** The HTML of one basket line, found by its name. */
function basketLine(page: string, name: string): string {
  const found = page.split('<article').slice(1).find((c) => c.includes(`>${name}</h2>`));
  assert.ok(found, `no line for ${name}`);
  return found;
}

function view(over: Partial<BasketView>): BasketView {
  return {
    currency: 'CZK',
    locale: 'cs-CZ',
    items: [],
    lines: [],
    totalMinor: 0,
    itemCount: 0,
    messages: [],
    changed: false,
    ...over,
  };
}

// --- The catalog ---

test('the header links to the basket with "Basket (0)" when it is empty', (t) => {
  const page = catalogPage(seededDb(t));
  assert.match(page, /<a class="basket-link" href="\/basket">Basket \(0\)<\/a>/);
});

test('the header count is the sum of the amounts', (t) => {
  const db = seededDb(t);
  const page = catalogPage(db, [{ productId: idOf(db, 'sencha'), amount: 2 }, { productId: idOf(db, 'Clay teapot'), amount: 1 }]);
  assert.match(page, />Basket \(3\)<\/a>/);
});

test('a product in stock has the "Add to basket" form with its id', (t) => {
  const db = seededDb(t);
  const sencha = card(catalogPage(db), 'sencha');
  assert.match(sencha, /<form class="add-form" method="post" action="\/basket\/add">/);
  assert.ok(sencha.includes(`<input type="hidden" name="product" value="${idOf(db, 'sencha')}">`));
  assert.ok(sencha.includes('>Add to basket</button>'));
  assert.ok(!sencha.includes('In your basket'));
});

test('teapots and cups have the "Add to basket" form too', (t) => {
  const page = catalogPage(seededDb(t));
  assert.ok(card(page, 'Clay teapot').includes('>Add to basket</button>'));
  assert.ok(card(page, 'Tea cup').includes('>Add to basket</button>'));
});

test('an out of stock product has no "Add to basket" form', (t) => {
  const gyokuro = card(catalogPage(seededDb(t)), 'Gyokuro');
  assert.ok(!gyokuro.includes('<form'));
  assert.ok(!gyokuro.includes('Add to basket'));
  assert.ok(gyokuro.includes('>Out of stock</span>'));
});

test('a product in the basket shows its amount and still has the form', (t) => {
  const db = seededDb(t);
  const sencha = card(catalogPage(db, [{ productId: idOf(db, 'sencha'), amount: 2 }]), 'sencha');
  assert.ok(sencha.includes('<p class="in-basket">In your basket: 2</p>'));
  assert.ok(sencha.includes('>Add to basket</button>'));
});

test('all the stock in the basket shows "That is all we have." and no form, and no stock count', (t) => {
  const db = seededDb(t);
  const teapot = card(catalogPage(db, [{ productId: idOf(db, 'Clay teapot'), amount: 2 }]), 'Clay teapot');
  assert.ok(teapot.includes('In your basket: 2'));
  assert.ok(teapot.includes('That is all we have.'));
  assert.ok(!teapot.includes('<form'));
});

test('the catalog with a basket still never shows a stock count', (t) => {
  const db = seededDb(t);
  db.exec(`UPDATE products SET stock = 7777 WHERE name = 'sencha'`);
  const page = catalogPage(db, [{ productId: idOf(db, 'sencha'), amount: 3 }]);
  assert.ok(!page.includes('7777'));
});

// --- The basket page ---

test('the basket page lists the lines in order, with price for one, amount and line price', (t) => {
  const db = seededDb(t);
  const page = renderBasketPage(readBasket(db, [{ productId: idOf(db, 'sencha'), amount: 2 }, { productId: idOf(db, 'Clay teapot'), amount: 1 }]));
  assert.match(page, /<title>Your basket — Kettlebird<\/title>/);
  assert.match(page, /<h1>Your basket<\/h1>/);
  assert.ok(page.indexOf('>sencha</h2>') < page.indexOf('>Clay teapot</h2>'));

  const sencha = basketLine(page, 'sencha');
  assert.ok(sencha.includes(`<span class="price">189${NBSP}Kč</span> each`));
  assert.match(sencha, /name="amount" value="2"/);
  assert.ok(sencha.includes(`<p class="line-price">378${NBSP}Kč</p>`));
  assert.ok(sencha.includes('>Update</button>'));
  assert.ok(sencha.includes('>Remove</button>'));
  assert.ok(sencha.includes('<label for="amount-'));

  const teapot = basketLine(page, 'Clay teapot');
  assert.ok(teapot.includes(`<span class="price">1${NBSP}290${NBSP}Kč</span> each`));
  assert.match(teapot, /name="amount" value="1"/);
  assert.ok(teapot.includes(`<p class="line-price">1${NBSP}290${NBSP}Kč</p>`));
});

test('the basket page shows the total, with no-break spaces, and says shipping is not included', (t) => {
  const db = seededDb(t);
  const page = renderBasketPage(readBasket(db, [{ productId: idOf(db, 'sencha'), amount: 2 }, { productId: idOf(db, 'Clay teapot'), amount: 1 }]));
  assert.ok(page.includes(`<strong class="total-price">1${NBSP}668${NBSP}Kč</strong>`));
  assert.ok(page.includes('Shipping is not included.'));
  assert.match(page, />Basket \(3\)<\/a>/);
});

test('the amount field has min 0, step 1, and no max', (t) => {
  const db = seededDb(t);
  const page = renderBasketPage(readBasket(db, [{ productId: idOf(db, 'sencha'), amount: 2 }]));
  assert.match(page, /type="number" name="amount" value="2" min="0" step="1" inputmode="numeric"/);
  assert.ok(!page.includes('max='));
});

test('an empty basket says so, links to the catalog, and has no total', () => {
  const page = renderBasketPage(view({}));
  assert.ok(page.includes('<p class="empty">Your basket is empty.</p>'));
  assert.ok(page.includes('<a href="/">Back to the tea</a>'));
  assert.ok(!page.includes('Total'));
  assert.ok(!page.includes('<article'));
  assert.match(page, />Basket \(0\)<\/a>/);
});

test('messages show in a status box, escaped', () => {
  const page = renderBasketPage(view({ messages: ['We have only 5 of <b>sencha</b>.'] }));
  assert.match(page, /<div class="notices" role="status">/);
  assert.ok(page.includes('<p>We have only 5 of &lt;b&gt;sencha&lt;/b&gt;.</p>'));
});

test('no message box when there are no messages', () => {
  assert.ok(!renderBasketPage(view({})).includes('notices'));
});

test('a name with markup shows as written', () => {
  const page = renderBasketPage(view({
    items: [{ productId: 1, name: '<b>Bold</b>', priceMinor: 9900, amount: 1, linePriceMinor: 9900, allOfStock: false }],
    lines: [{ productId: 1, amount: 1 }],
    totalMinor: 9900,
    itemCount: 1,
  }));
  assert.ok(page.includes('>&lt;b&gt;Bold&lt;/b&gt;</h2>'));
  assert.ok(!page.includes('<b>Bold'));
});

test('the basket page loads nothing from another host and has no script', (t) => {
  const db = seededDb(t);
  const page = renderBasketPage(readBasket(db, [{ productId: idOf(db, 'sencha'), amount: 1 }]));
  assert.ok(!/https?:\/\//.test(page));
  assert.ok(!page.includes('<script'));
});
