import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addOne,
  cleanBasket,
  lineLimit,
  parseBasket,
  priceBasket,
  removeLine,
  serializeBasket,
  setAmount,
} from '../../src/basket.ts';
import type { BasketEntry } from '../../src/basket.ts';
import { bySlug, gyokuro, konvice, sencha } from './fixtures.ts';

const e = (slug: string, amount: number): BasketEntry => ({ slug, amount });

test('parse and write give back the same list', () => {
  const list = [e('sencha-kagoshima', 2), e('litinova-konvice', 1)];
  assert.deepEqual(parseBasket(serializeBasket(list)), list);
});

test('junk gives an empty basket', () => {
  assert.deepEqual(parseBasket(undefined), []);
  assert.deepEqual(parseBasket(''), []);
  assert.deepEqual(parseBasket('%E0%A4%A'), []);
  assert.deepEqual(parseBasket('x'.repeat(5000)), []);
});

test('bad lines are dropped', () => {
  assert.deepEqual(parseBasket('sencha-kagoshima:0,gyokuro:-1,a:1.5,b:1000,c:007,Sencha:1,d:2:3,earl-grey:3'), [
    e('earl-grey', 3),
  ]);
});

test('the same slug twice merges', () => {
  assert.deepEqual(parseBasket('a:2,b:1,a:3'), [e('a', 5), e('b', 1)]);
  assert.deepEqual(parseBasket('a:999,a:5'), [e('a', 999)]);
});

test('clean drops unknown slugs and lowers to the stock', () => {
  const products = bySlug(sencha(), konvice());
  assert.deepEqual(cleanBasket([e('nope', 1), e('sencha-kagoshima', 20), e('litinova-konvice', 2)], products), [
    e('sencha-kagoshima', 12),
    e('litinova-konvice', 2),
  ]);
});

test('clean keeps a sold-out line', () => {
  assert.deepEqual(cleanBasket([e('gyokuro', 4)], bySlug(gyokuro())), [e('gyokuro', 4)]);
});

test('the limit is 999', () => {
  assert.equal(lineLimit(sencha({ stock: 5000 })), 999);
  assert.equal(lineLimit(konvice()), 3);
});

test('price a basket', () => {
  const priced = priceBasket(
    [e('sencha-kagoshima', 2), e('gyokuro', 1), e('litinova-konvice', 3)],
    bySlug(sencha(), gyokuro(), konvice()),
  );
  assert.equal(priced.lines.length, 3);
  const [s, g, k] = priced.lines;
  assert.equal(s!.product.slug, 'sencha-kagoshima');
  assert.equal(s!.amount, 2);
  assert.equal(s!.lineTotalHalere, 44000);
  assert.equal(s!.inStock, true);
  assert.equal(s!.atLimit, false);
  assert.equal(g!.inStock, false);
  assert.equal(g!.lineTotalHalere, 0);
  assert.equal(k!.atLimit, true);
  assert.equal(priced.pieces, 6);
  assert.equal(priced.totalHalere, 431000);
});

test('haléře add up exactly', () => {
  const priced = priceBasket([e('sencha-kagoshima', 3)], bySlug(sencha({ priceHalere: 21950 })));
  assert.equal(priced.lines[0]!.lineTotalHalere, 65850);
  assert.equal(priced.totalHalere, 65850);
});

test('add counts up and stops at the stock', () => {
  assert.deepEqual(addOne([], sencha()), [e('sencha-kagoshima', 1)]);
  assert.deepEqual(addOne([e('sencha-kagoshima', 1)], sencha()), [e('sencha-kagoshima', 2)]);
  assert.deepEqual(addOne([e('litinova-konvice', 3)], konvice()), [e('litinova-konvice', 3)]);
  assert.deepEqual(addOne([], gyokuro()), []);
  assert.deepEqual(addOne([e('sencha-kagoshima', 1)], konvice()), [e('sencha-kagoshima', 1), e('litinova-konvice', 1)]);
});

test('set amount', () => {
  assert.deepEqual(setAmount([e('sencha-kagoshima', 2)], sencha(), 5), [e('sencha-kagoshima', 5)]);
  assert.deepEqual(setAmount([e('sencha-kagoshima', 2)], sencha(), 50), [e('sencha-kagoshima', 12)]);
  assert.deepEqual(setAmount([e('sencha-kagoshima', 2)], sencha(), 0), []);
  assert.deepEqual(setAmount([], sencha(), 3), []);
  assert.deepEqual(setAmount([e('gyokuro', 2)], gyokuro(), 1), [e('gyokuro', 2)]);
  assert.deepEqual(setAmount([e('gyokuro', 2)], gyokuro(), 0), []);
  assert.deepEqual(
    setAmount([e('litinova-konvice', 1), e('sencha-kagoshima', 2)], sencha(), 4),
    [e('litinova-konvice', 1), e('sencha-kagoshima', 4)],
  );
});

test('remove a line', () => {
  assert.deepEqual(removeLine([e('sencha-kagoshima', 1), e('litinova-konvice', 1)], 'sencha-kagoshima'), [
    e('litinova-konvice', 1),
  ]);
});

test('inputs are not changed', () => {
  const frozen = Object.freeze([Object.freeze(e('sencha-kagoshima', 1))]);
  assert.deepEqual(addOne(frozen, sencha()), [e('sencha-kagoshima', 2)]);
  assert.deepEqual(setAmount(frozen, sencha(), 3), [e('sencha-kagoshima', 3)]);
  assert.deepEqual(removeLine(frozen, 'sencha-kagoshima'), []);
  assert.deepEqual(frozen, [e('sencha-kagoshima', 1)]);
});
