// Spec basket: Add to basket from the catalog; Out of stock products stay out
// of the basket; Change the amount; Take a product out; Amount not above the
// stock (the line rules). Design D1: the cookie format; D3: addOne, setAmount,
// removeLine.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  addOne,
  basketCookie,
  formatBasket,
  parseBasket,
  readBasket,
  removeLine,
  setAmount,
  type BasketLine,
} from '../../src/basket.ts';
import { migrate } from '../../src/db/migrations.ts';
import { knownKinds, loadSeed, readSeed } from '../../src/seed.ts';
import { TEST_SEED } from '../helpers.ts';

const line = (productId: number, amount: number): BasketLine => ({ productId, amount });

// --- The cookie format ---

test('a basket value goes in and out with its order kept', () => {
  const lines = parseBasket('12:2.7:1');
  assert.deepEqual(lines, [line(12, 2), line(7, 1)]);
  assert.equal(formatBasket(lines), '12:2.7:1');
});

test('no value gives an empty basket', () => {
  assert.deepEqual(parseBasket(undefined), []);
  assert.deepEqual(parseBasket(null), []);
  assert.deepEqual(parseBasket(''), []);
});

test('a value that breaks the rules gives an empty basket', () => {
  const fiftyOne = Array.from({ length: 51 }, (_, i) => `${i + 1}:1`).join('.');
  for (const bad of ['12:0', '12:10000', 'a:1', '12:2.', '0:1', '12', ':1', '12:-1', '12:1.7:x', fiftyOne]) {
    assert.deepEqual(parseBasket(bad), [], bad);
  }
});

test('50 lines is the most a basket holds', () => {
  const fifty = Array.from({ length: 50 }, (_, i) => `${i + 1}:1`).join('.');
  assert.equal(parseBasket(fifty).length, 50);
});

test('a second line for the same product is dropped', () => {
  assert.deepEqual(parseBasket('12:2.12:5'), [line(12, 2)]);
});

test('the cookie for a basket lasts 2 hours, and is HttpOnly and SameSite=Lax', () => {
  assert.equal(basketCookie([line(12, 2), line(7, 1)]), 'basket=12:2.7:1; Path=/; Max-Age=7200; HttpOnly; SameSite=Lax');
});

test('the cookie for an empty basket deletes it', () => {
  assert.equal(basketCookie([]), 'basket=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
});

// --- addOne ---

test('add to an empty basket gives 1', () => {
  assert.deepEqual(addOne([], 12, 5), [line(12, 1)]);
});

test('a second add gives 2, in one line', () => {
  assert.deepEqual(addOne([line(12, 1)], 12, 5), [line(12, 2)]);
});

test('a new product goes at the end', () => {
  assert.deepEqual(addOne([line(12, 1)], 7, 5), [line(12, 1), line(7, 1)]);
});

test('add when the basket holds all the stock changes nothing', () => {
  assert.deepEqual(addOne([line(12, 2)], 12, 2), [line(12, 2)]);
});

test('add with a stock of 0 changes nothing', () => {
  assert.deepEqual(addOne([], 12, 0), []);
  assert.deepEqual(addOne([line(7, 1)], 12, 0), [line(7, 1)]);
});

test('add when the amount is above the stock gives the stock', () => {
  assert.deepEqual(addOne([line(12, 7)], 12, 5), [line(12, 5)]);
});

test('add does not make a 51st line', () => {
  const fifty = Array.from({ length: 50 }, (_, i) => line(i + 1, 1));
  assert.equal(addOne(fifty, 999, 5).length, 50);
});

// --- setAmount ---

test('set 3 gives 3', () => {
  assert.deepEqual(setAmount([line(12, 1), line(7, 1)], 12, 3), [line(12, 3), line(7, 1)]);
});

test('set 0 takes the line out', () => {
  assert.deepEqual(setAmount([line(12, 1), line(7, 1)], 12, 0), [line(7, 1)]);
});

test('set keeps an amount above the stock as asked, up to 9999', () => {
  assert.deepEqual(setAmount([line(12, 1)], 12, 9), [line(12, 9)]);
  assert.deepEqual(setAmount([line(12, 1)], 12, 20000), [line(12, 9999)]);
});

test('set on a product that is not in the basket changes nothing', () => {
  assert.deepEqual(setAmount([line(12, 1)], 7, 3), [line(12, 1)]);
});

// --- removeLine ---

test('remove keeps the other lines in their order', () => {
  assert.deepEqual(removeLine([line(1, 1), line(2, 2), line(3, 3)], 2), [line(1, 1), line(3, 3)]);
});

test('remove of the last line gives an empty basket', () => {
  assert.deepEqual(removeLine([line(12, 1)], 12), []);
});

// --- readBasket: spec Basket page lists the products; Basket total; Basket
// follows the current stock; Product no longer for sale; Basket shows the
// current price ---

function seededDb(t: { after: (fn: () => void) => void }): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  loadSeed(db, readSeed(TEST_SEED, knownKinds(db)));
  t.after(() => db.close());
  return db;
}

function idOf(db: DatabaseSync, name: string): number {
  const row = db.prepare('SELECT id FROM products WHERE name = ?').get(name) as { id: number } | undefined;
  assert.ok(row, `no product ${name}`);
  return row.id;
}

test('two lines give their line prices, the total and the item count', (t) => {
  const db = seededDb(t);
  const sencha = idOf(db, 'sencha');
  const teapot = idOf(db, 'Clay teapot');
  const view = readBasket(db, [line(sencha, 2), line(teapot, 1)]);
  assert.deepEqual(
    view.items.map((i) => [i.name, i.priceMinor, i.amount, i.linePriceMinor]),
    [['sencha', 18900, 2, 37800], ['Clay teapot', 129000, 1, 129000]],
  );
  assert.equal(view.totalMinor, 166800);
  assert.equal(view.itemCount, 3);
  assert.equal(view.currency, 'CZK');
  assert.equal(view.locale, 'cs-CZ');
  assert.deepEqual(view.messages, []);
  assert.equal(view.changed, false);
  assert.deepEqual(view.lines, [line(sencha, 2), line(teapot, 1)]);
});

test('all the stock in the basket is marked, and less is not', (t) => {
  const db = seededDb(t);
  const view = readBasket(db, [line(idOf(db, 'Clay teapot'), 2), line(idOf(db, 'sencha'), 2)]);
  assert.deepEqual(view.items.map((i) => i.allOfStock), [true, false]);
});

test('a stock below the amount lowers the amount, with a message', (t) => {
  const db = seededDb(t);
  const sencha = idOf(db, 'sencha');
  db.prepare('UPDATE products SET stock = 3 WHERE id = ?').run(sencha);
  const view = readBasket(db, [line(sencha, 4)]);
  assert.equal(view.items[0]?.amount, 3);
  assert.deepEqual(view.lines, [line(sencha, 3)]);
  assert.deepEqual(view.messages, ['We have only 3 of sencha.']);
  assert.equal(view.changed, true);
});

test('a stock of 0 takes the line out, with a message', (t) => {
  const db = seededDb(t);
  const sencha = idOf(db, 'sencha');
  const assam = idOf(db, 'Assam');
  db.prepare('UPDATE products SET stock = 0 WHERE id = ?').run(sencha);
  const view = readBasket(db, [line(sencha, 1), line(assam, 1)]);
  assert.deepEqual(view.items.map((i) => i.name), ['Assam']);
  assert.deepEqual(view.messages, ['sencha is out of stock now. We took it out of your basket.']);
  assert.equal(view.changed, true);
});

test('products that no longer exist go out, with one message for all of them', (t) => {
  const db = seededDb(t);
  const sencha = idOf(db, 'sencha');
  const assam = idOf(db, 'Assam');
  const cup = idOf(db, 'Tea cup');
  db.prepare('DELETE FROM products WHERE id IN (?, ?)').run(sencha, assam);
  const view = readBasket(db, [line(sencha, 1), line(cup, 1), line(assam, 1)]);
  assert.deepEqual(view.items.map((i) => i.name), ['Tea cup']);
  assert.deepEqual(view.messages, ['A product in your basket is no longer for sale. We took it out.']);
  assert.equal(view.changed, true);
});

test('the basket uses the price a product has now', (t) => {
  const db = seededDb(t);
  const sencha = idOf(db, 'sencha');
  db.prepare('UPDATE products SET price_minor = 19900 WHERE id = ?').run(sencha);
  const view = readBasket(db, [line(sencha, 2)]);
  assert.equal(view.items[0]?.priceMinor, 19900);
  assert.equal(view.items[0]?.linePriceMinor, 39800);
  assert.equal(view.totalMinor, 39800);
  assert.equal(view.changed, false);
});

test('an empty basket has total 0 and count 0', (t) => {
  const view = readBasket(seededDb(t), []);
  assert.deepEqual(view.items, []);
  assert.equal(view.totalMinor, 0);
  assert.equal(view.itemCount, 0);
  assert.equal(view.changed, false);
});
