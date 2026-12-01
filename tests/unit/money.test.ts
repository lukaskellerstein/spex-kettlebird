import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHOP } from '../../src/config.ts';
import { formatPrice } from '../../src/money.ts';

// Intl puts a no-break space (U+00A0) between the thousands, and before "Kč".
const NBSP = ' ';

test('the store sells in Czech crowns', () => {
  assert.equal(SHOP.currency, 'CZK');
  assert.equal(SHOP.locale, 'cs-CZ');
});

test('writes a whole crown amount with no decimals', () => {
  assert.equal(formatPrice(18900, 'CZK', 'cs-CZ'), `189${NBSP}Kč`);
  assert.equal(formatPrice(149000, 'CZK', 'cs-CZ'), `1${NBSP}490${NBSP}Kč`);
});

test('writes haléře with a decimal comma', () => {
  assert.equal(formatPrice(18950, 'CZK', 'cs-CZ'), `189,50${NBSP}Kč`);
  assert.equal(formatPrice(5, 'CZK', 'cs-CZ'), `0,05${NBSP}Kč`);
});

test('follows the decimals of the currency', () => {
  assert.equal(formatPrice(1250, 'EUR', 'en-IE'), '€12.50');
  assert.equal(formatPrice(1250, 'JPY', 'en-US'), '¥1,250');
});
