import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupByCode } from '../../src/catalog/groups.ts';
import { formatPrice } from '../../src/catalog/price.ts';

const NBSP = String.fromCharCode(0xa0);

describe('formatPrice (FR-007, research R8)', () => {
  it('writes whole korunas the Czech way, with no-break spaces', () => {
    assert.equal(formatPrice(189), `189${NBSP}Kč`);
    assert.equal(formatPrice(1290), `1${NBSP}290${NBSP}Kč`);
    assert.equal(formatPrice(12490), `12${NBSP}490${NBSP}Kč`);
    assert.equal(formatPrice(1000000), `1${NBSP}000${NBSP}000${NBSP}Kč`);
  });

  it('has no decimals and no CZK', () => {
    for (const price of [1, 189, 1290, 12490]) {
      const text = formatPrice(price);
      assert.ok(!text.includes(',00'));
      assert.ok(!text.includes('CZK'));
      assert.ok(!text.includes(' '), 'only no-break spaces');
    }
  });
});

describe('unit text (FR-006)', () => {
  it('a tea price is for one 100 g pack', () => {
    assert.equal(groupByCode('green').unit, 'for 100 g');
  });

  it('a teapot or cup price is for one item (contracts/store-page.md → Price text)', () => {
    const unit = groupByCode('teaware').unit;
    assert.equal(unit, 'each');
    assert.equal(`${formatPrice(1290)} ${unit}`, `1${NBSP}290${NBSP}Kč each`);
    assert.equal(`${formatPrice(12490)} ${unit}`, `12${NBSP}490${NBSP}Kč each`);
  });
});
