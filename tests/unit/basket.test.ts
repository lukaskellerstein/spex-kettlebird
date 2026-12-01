import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  addOne,
  basketOf,
  EMPTY_BASKET,
  findProduct,
  formatBasket,
  MAX_QUANTITY,
  parseBasket,
  priceBasket,
  removeLine,
  setQuantity,
} from '../../src/basket.ts';
import { productId, setStock, testDatabase } from './helpers.ts';

const entries = (basket: ReadonlyMap<number, number>) => [...basket];

describe('parseBasket and formatBasket', () => {
  test('read back what they write, in the same order', () => {
    const basket = new Map([
      [11, 2],
      [4, 1],
    ]);
    assert.equal(formatBasket(basket), '11:2|4:1');
    assert.deepEqual(entries(parseBasket('11:2|4:1')), [
      [11, 2],
      [4, 1],
    ]);
  });

  test('an empty or missing cookie is an empty basket', () => {
    assert.equal(parseBasket(undefined).size, 0);
    assert.equal(parseBasket('').size, 0);
    assert.equal(formatBasket(EMPTY_BASKET), '');
  });

  test('skips every part that is not valid', () => {
    const value = '3:1|x:2|4:-1|5:0|0:3|6:1.5|7:2:1|8:1234|9:abc||10:2';
    assert.deepEqual(entries(parseBasket(value)), [
      [3, 1],
      [10, 2],
    ]);
  });

  test('adds up a product that comes twice, but not over the maximum', () => {
    assert.deepEqual(entries(parseBasket('3:2|3:4')), [[3, 6]]);
    assert.deepEqual(entries(parseBasket('3:90|3:90')), [[3, MAX_QUANTITY]]);
    assert.deepEqual(entries(parseBasket('3:500')), [[3, MAX_QUANTITY]]);
  });
});

describe('addOne', () => {
  test('puts a product in the basket, then one more each time', () => {
    const once = addOne(EMPTY_BASKET, { id: 7, stock: 5 });
    assert.deepEqual(entries(once), [[7, 1]]);
    assert.deepEqual(entries(addOne(once, { id: 7, stock: 5 })), [[7, 2]]);
  });

  test('keeps the order in which the products went in', () => {
    let basket = addOne(EMPTY_BASKET, { id: 9, stock: 5 });
    basket = addOne(basket, { id: 2, stock: 5 });
    basket = addOne(basket, { id: 9, stock: 5 });
    assert.deepEqual(entries(basket), [
      [9, 2],
      [2, 1],
    ]);
  });

  test('refuses a product that is out of stock', () => {
    assert.equal(addOne(EMPTY_BASKET, { id: 7, stock: 0 }), EMPTY_BASKET);
  });

  test('refuses more than we have', () => {
    const basket = new Map([[7, 3]]);
    assert.equal(addOne(basket, { id: 7, stock: 3 }), basket);
  });

  test(`refuses more than ${MAX_QUANTITY} of one product`, () => {
    const basket = new Map([[7, MAX_QUANTITY]]);
    assert.equal(addOne(basket, { id: 7, stock: 1000 }), basket);
  });

  test('does not change the basket it gets', () => {
    const basket = new Map([[7, 1]]);
    addOne(basket, { id: 7, stock: 5 });
    assert.deepEqual(entries(basket), [[7, 1]]);
  });
});

describe('setQuantity and removeLine', () => {
  const basket = new Map([
    [7, 2],
    [8, 1],
  ]);

  test('sets a new amount, in the same place', () => {
    assert.deepEqual(entries(setQuantity(basket, 7, 5)), [
      [7, 5],
      [8, 1],
    ]);
  });

  test('0 takes the product out', () => {
    assert.deepEqual(entries(setQuantity(basket, 7, 0)), [[8, 1]]);
  });

  test(`keeps the amount at ${MAX_QUANTITY} at most`, () => {
    assert.deepEqual(entries(setQuantity(basket, 8, 5000)), [
      [7, 2],
      [8, MAX_QUANTITY],
    ]);
  });

  test('does not put in a product that is not in the basket', () => {
    assert.equal(setQuantity(basket, 99, 3), basket);
  });

  test('removeLine takes a product out, and ignores one that is not there', () => {
    assert.deepEqual(entries(removeLine(basket, 8)), [[7, 2]]);
    assert.equal(removeLine(basket, 99), basket);
  });
});

describe('priceBasket', () => {
  test('gives each line its price and sum, and the total', () => {
    const db = testDatabase();
    const sencha = productId(db, 'sencha'); // 189 Kč
    const teapot = productId(db, 'cast-iron-teapot'); // 1 490 Kč
    const priced = priceBasket(
      db,
      new Map([
        [sencha, 2],
        [teapot, 1],
      ]),
    );
    assert.deepEqual(
      priced.lines.map((line) => [line.slug, line.quantity, line.priceCents, line.totalCents]),
      [
        ['sencha', 2, 18900, 37800],
        ['cast-iron-teapot', 1, 149000, 149000],
      ],
    );
    assert.equal(priced.count, 3);
    assert.equal(priced.totalCents, 186800);
  });

  test('takes the price from the database, so a new price shows at once', () => {
    const db = testDatabase();
    const sencha = productId(db, 'sencha');
    db.prepare("UPDATE products SET price_cents = 20000 WHERE slug = 'sencha'").run();
    assert.equal(priceBasket(db, new Map([[sencha, 2]])).totalCents, 40000);
  });

  test('drops a product that is no longer in the store', () => {
    const db = testDatabase();
    const sencha = productId(db, 'sencha');
    const priced = priceBasket(
      db,
      new Map([
        [9999, 1],
        [sencha, 1],
      ]),
    );
    assert.deepEqual(
      priced.lines.map((line) => line.slug),
      ['sencha'],
    );
    assert.deepEqual(entries(basketOf(priced)), [[sencha, 1]]);
  });

  test('keeps a line that went out of stock, but counts it as 0', () => {
    const db = testDatabase();
    const sencha = productId(db, 'sencha');
    const assam = productId(db, 'assam');
    setStock(db, 'sencha', 0);
    const priced = priceBasket(
      db,
      new Map([
        [sencha, 2],
        [assam, 1],
      ]),
    );
    const line = priced.lines[0]!;
    assert.equal(line.slug, 'sencha');
    assert.equal(line.wanted, 2);
    assert.equal(line.quantity, 0);
    assert.equal(line.totalCents, 0);
    assert.equal(line.canAddMore, false);
    assert.equal(priced.count, 1);
    assert.equal(priced.totalCents, 16900);
    // The visitor still sees it, so it stays in the cookie.
    assert.equal(basketOf(priced).get(sencha), 2);
  });

  test('never counts more than we have', () => {
    const db = testDatabase();
    const sencha = productId(db, 'sencha');
    setStock(db, 'sencha', 3);
    const line = priceBasket(db, new Map([[sencha, 5]])).lines[0]!;
    assert.equal(line.wanted, 5);
    assert.equal(line.quantity, 3);
    assert.equal(line.totalCents, 3 * 18900);
    assert.equal(line.canAddMore, false);
  });

  test('says if one more fits', () => {
    const db = testDatabase();
    const teapot = productId(db, 'cast-iron-teapot'); // 4 in stock
    assert.equal(priceBasket(db, new Map([[teapot, 3]])).lines[0]!.canAddMore, true);
    assert.equal(priceBasket(db, new Map([[teapot, 4]])).lines[0]!.canAddMore, false);
  });

  test('an empty basket costs nothing', () => {
    assert.deepEqual(priceBasket(testDatabase(), EMPTY_BASKET), {
      lines: [],
      count: 0,
      totalCents: 0,
    });
  });
});

describe('findProduct', () => {
  test('gives the id, slug and stock of a product', () => {
    const db = testDatabase();
    const product = findProduct(db, productId(db, 'gunpowder'));
    assert.equal(product?.slug, 'gunpowder');
    assert.equal(product?.stock, 0);
  });

  test('gives nothing for an unknown id', () => {
    assert.equal(findProduct(testDatabase(), 9999), undefined);
  });
});
