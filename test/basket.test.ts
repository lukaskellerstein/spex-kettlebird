import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  addToBasket,
  basketCookie,
  MAX_LINES,
  parseBasket,
  priceBasket,
  removeFromBasket,
  serializeBasket,
  setQuantity,
  type Basket,
} from '../src/basket.ts';
import { product } from './helpers.ts';

const sencha = product({ id: 1, name: 'Sencha', priceCents: 18900, stock: 5 });
const cup = product({ id: 2, kind: 'teaware', name: 'Cup', priceCents: 22000, stock: 3 });
const dragonWell = product({ id: 3, name: 'Dragon Well', priceCents: 29000, stock: 0 });

describe('the basket cookie', () => {
  test('keeps ids, amounts and their order', () => {
    const basket: Basket = [
      { productId: 12, quantity: 2 },
      { productId: 5, quantity: 1 },
    ];
    assert.equal(serializeBasket(basket), '12:2|5:1');
    assert.deepEqual(parseBasket('12:2|5:1'), basket);
  });

  test('leaves out every part it does not understand', () => {
    assert.deepEqual(parseBasket(undefined), []);
    assert.deepEqual(parseBasket(''), []);
    assert.deepEqual(parseBasket('1:2|x:1|3:0|0:4|4:-1|5:1.5|6:99999|7:3|7:9|%20|8'), [
      { productId: 1, quantity: 2 },
      { productId: 7, quantity: 3 },
    ]);
  });

  test(`holds at most ${MAX_LINES} lines`, () => {
    const value = Array.from({ length: MAX_LINES + 5 }, (_, i) => `${i + 1}:1`).join('|');
    assert.equal(parseBasket(value).length, MAX_LINES);
  });

  test('stays 2 hours, and an empty basket deletes the cookie', () => {
    assert.equal(
      basketCookie([{ productId: 1, quantity: 2 }]),
      'basket=1:2; Path=/; Max-Age=7200; HttpOnly; SameSite=Lax',
    );
    assert.equal(basketCookie([]), 'basket=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
  });
});

describe('addToBasket', () => {
  test('adds one, and one more each time, at the end', () => {
    let basket = addToBasket([], sencha);
    basket = addToBasket(basket, cup);
    basket = addToBasket(basket, sencha);
    assert.deepEqual(basket, [
      { productId: 1, quantity: 2 },
      { productId: 2, quantity: 1 },
    ]);
  });

  test('takes teapots and cups too', () => {
    assert.deepEqual(addToBasket([], cup), [{ productId: 2, quantity: 1 }]);
  });

  test('never puts in more than the stock', () => {
    const full = [{ productId: 2, quantity: 3 }];
    assert.equal(addToBasket(full, cup), full);
    assert.deepEqual(addToBasket([], sencha, 50), [{ productId: 1, quantity: 5 }]);
  });

  test('does not put in what is out of stock', () => {
    assert.deepEqual(addToBasket([], dragonWell), []);
  });

  test(`does not start line ${MAX_LINES + 1}`, () => {
    const basket = Array.from({ length: MAX_LINES }, (_, i) => ({ productId: 100 + i, quantity: 1 }));
    assert.equal(addToBasket(basket, sencha), basket);
  });
});

describe('setQuantity and removeFromBasket', () => {
  const basket: Basket = [
    { productId: 1, quantity: 2 },
    { productId: 2, quantity: 1 },
  ];

  test('changes the amount and keeps the order', () => {
    assert.deepEqual(setQuantity(basket, sencha, 4), [
      { productId: 1, quantity: 4 },
      { productId: 2, quantity: 1 },
    ]);
  });

  test('never sets more than the stock', () => {
    assert.deepEqual(setQuantity(basket, cup, 10)[1], { productId: 2, quantity: 3 });
  });

  test('0 takes the item out', () => {
    assert.deepEqual(setQuantity(basket, sencha, 0), [{ productId: 2, quantity: 1 }]);
  });

  test('does not add an item that is not in the basket', () => {
    assert.equal(setQuantity([], sencha, 2).length, 0);
  });

  test('removeFromBasket takes one item out', () => {
    assert.deepEqual(removeFromBasket(basket, 1), [{ productId: 2, quantity: 1 }]);
    assert.deepEqual(removeFromBasket(basket, 99), basket);
  });
});

describe('priceBasket', () => {
  test('gives each line its price and the total of all lines', () => {
    const priced = priceBasket(
      [
        { productId: 1, quantity: 2 },
        { productId: 2, quantity: 1 },
      ],
      [sencha, cup],
    );
    assert.deepEqual(
      priced.lines.map((line) => [line.product.name, line.available, line.lineTotal]),
      [
        ['Sencha', 2, 37800],
        ['Cup', 1, 22000],
      ],
    );
    assert.equal(priced.total, 59800);
    assert.equal(priced.count, 3);
  });

  test('keeps an item that went out of stock, but does not count it', () => {
    const priced = priceBasket([{ productId: 3, quantity: 1 }], [dragonWell]);
    assert.equal(priced.lines.length, 1);
    assert.equal(priced.lines[0]?.available, 0);
    assert.equal(priced.total, 0);
    assert.equal(priced.count, 0);
  });

  test('counts no more than the stock', () => {
    const priced = priceBasket([{ productId: 2, quantity: 5 }], [cup]);
    assert.equal(priced.lines[0]?.quantity, 5);
    assert.equal(priced.lines[0]?.available, 3);
    assert.equal(priced.total, 66000);
  });

  test('drops an item that is no longer in the store', () => {
    const priced = priceBasket([{ productId: 42, quantity: 1 }], [sencha]);
    assert.deepEqual(priced, { lines: [], count: 0, total: 0 });
  });
});
