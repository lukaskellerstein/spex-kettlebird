import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPrice, parsePrice } from '../../src/money.ts';

const NBSP = ' ';

test('parsePrice turns whole crowns into haléře', () => {
  assert.equal(parsePrice('189'), 18900);
  assert.equal(parsePrice('0'), 0);
  assert.equal(parsePrice('1290'), 129000);
});

test('parsePrice rejects everything that is not whole crowns', () => {
  for (const bad of ['189.50', '189,50', '-1', '1e3', ' 189', '189 ', '', '12a', '0x10', '1234567890']) {
    assert.throws(() => parsePrice(bad), /not a whole number of crowns/, `"${bad}" must fail`);
  }
});

test('formatPrice shows whole crowns in the Czech format', () => {
  assert.equal(formatPrice(18900, 'CZK', 'cs-CZ'), `189${NBSP}Kč`);
  assert.equal(formatPrice(129000, 'CZK', 'cs-CZ'), `1${NBSP}290${NBSP}Kč`);
  assert.equal(formatPrice(0, 'CZK', 'cs-CZ'), `0${NBSP}Kč`);
});

test('formatPrice throws on a haléř remainder instead of rounding', () => {
  assert.throws(() => formatPrice(18950, 'CZK', 'cs-CZ'), /remainder/);
  assert.throws(() => formatPrice(-100, 'CZK', 'cs-CZ'));
  assert.throws(() => formatPrice(1.5, 'CZK', 'cs-CZ'));
});
