import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPrice } from '../../src/money.ts';

const NBSP = ' ';

test('whole crowns show no decimals', () => {
  assert.equal(formatPrice(22000), `220${NBSP}Kč`);
  assert.equal(formatPrice(129000), `1${NBSP}290${NBSP}Kč`);
});

test('other prices show two decimals', () => {
  assert.equal(formatPrice(21950), `219,50${NBSP}Kč`);
});

test('rejects a price that is not a whole number of haléře', () => {
  assert.throws(() => formatPrice(10.5), RangeError);
});
