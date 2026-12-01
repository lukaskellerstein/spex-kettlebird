import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stockMark } from '../../src/catalog/product.ts';

describe('stockMark (FR-008)', () => {
  it('a stock of 0 is out of stock', () => {
    assert.deepEqual(stockMark(0), { text: 'Out of stock', className: 'stock-out' });
  });

  it('a stock of 1 or more is in stock', () => {
    assert.deepEqual(stockMark(1), { text: 'In stock', className: 'stock-in' });
    assert.deepEqual(stockMark(12), { text: 'In stock', className: 'stock-in' });
  });
});
