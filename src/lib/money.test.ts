import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkMinor, createMoneyFormat } from './money.ts';

function intlFormat(locale: string, currency: string, value: number): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(value);
}

describe('checkMinor', () => {
  test('money: accepts non-negative safe integers', () => {
    for (const minor of [0, 1, 1250, Number.MAX_SAFE_INTEGER]) assert.equal(checkMinor(minor), minor);
  });

  test('money: refuses negative, fractional, unsafe and non-finite amounts with a RangeError', () => {
    for (const minor of [-1, 1.5, 0.1, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Number.POSITIVE_INFINITY, -0.5]) {
      assert.throws(() => checkMinor(minor), RangeError, String(minor));
    }
  });
});

describe('createMoneyFormat', () => {
  test('story 1.2 AC 3: 1250 minor units format as Intl formats 12.50 euro in de-DE and 1250 yen in ja-JP', () => {
    const euro = createMoneyFormat({ currency: 'EUR', locale: 'de-DE' });
    assert.equal(euro(1250), intlFormat('de-DE', 'EUR', 12.5));
    assert.equal(euro(1250), '12,50 €');
    const yen = createMoneyFormat({ currency: 'JPY', locale: 'ja-JP' });
    assert.equal(yen(1250), intlFormat('ja-JP', 'JPY', 1250));
    assert.equal(yen(1250), '￥1,250');
  });

  test('money: small amounts keep their leading zeros, and three-digit currencies their third digit', () => {
    const euro = createMoneyFormat({ currency: 'EUR', locale: 'en-IE' });
    assert.equal(euro(0), intlFormat('en-IE', 'EUR', 0));
    assert.equal(euro(5), intlFormat('en-IE', 'EUR', 0.05));
    assert.equal(euro(50), intlFormat('en-IE', 'EUR', 0.5));
    const dinar = createMoneyFormat({ currency: 'BHD', locale: 'en-US' });
    assert.equal(dinar(1250), intlFormat('en-US', 'BHD', 1.25));
    assert.match(dinar(1250), /1\.250/);
  });

  test('money: the largest safe amount formats exactly, with no float rounding', () => {
    const dollar = createMoneyFormat({ currency: 'USD', locale: 'en-US' });
    assert.equal(dollar(Number.MAX_SAFE_INTEGER), '$90,071,992,547,409.91');
  });

  test('money: a formatter refuses an amount that is not a non-negative safe integer', () => {
    const euro = createMoneyFormat({ currency: 'EUR', locale: 'de-DE' });
    assert.throws(() => euro(12.5), RangeError);
    assert.throws(() => euro(-1), RangeError);
  });
});
