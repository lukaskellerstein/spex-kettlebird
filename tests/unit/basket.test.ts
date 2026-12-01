// Every row of research B5, with plain Product objects. No database, no HTTP.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addToBasket, checkBasket, toStoredLines } from '../../src/basket/basket.ts';
import type { StoredLine } from '../../src/basket/parse-basket.ts';
import type { GroupCode } from '../../src/catalog/groups.ts';
import type { Product } from '../../src/catalog/product.ts';

function product(
  id: number,
  name: string,
  priceCzk: number,
  stock: number,
  group: GroupCode = 'green',
): Product {
  return { id, groupCode: group, name, shortText: 'Text.', priceCzk, stock, hasPhoto: false };
}

const sencha = product(1, 'Sencha', 189, 12);
const gyokuro = product(3, 'Gyokuro', 1290, 0);
const castIron = product(14, 'Cast-iron teapot', 1290, 3, 'teaware');
const yixing = product(15, 'Yixing clay teapot', 12490, 1, 'teaware');
const cup = product(16, 'Porcelain cup', 249, 0, 'teaware');
const products = [sencha, gyokuro, castIron, yixing, cup];

const line = (id: number, amount: number, name = 'old name'): StoredLine => ({ id, amount, name });

describe('checkBasket (research B5)', () => {
  it('an empty basket', () => {
    assert.deepEqual(checkBasket([], products), { lines: [], dropped: [], totalCzk: 0, count: 0 });
  });

  it('in stock: line price = price of now × amount (FR-008)', () => {
    const view = checkBasket([line(1, 2)], products);
    assert.equal(view.lines.length, 1);
    const [l] = view.lines;
    assert.equal(l?.product, sencha);
    assert.equal(l?.amount, 2);
    assert.equal(l?.status, 'in-stock');
    assert.equal(l?.linePriceCzk, 378);
    assert.equal(l?.lowered, false);
    assert.equal(view.totalCzk, 378);
    assert.equal(view.count, 2);
  });

  it('a changed price shows the new price (FR-012)', () => {
    const view = checkBasket([line(1, 2)], [{ ...sencha, priceCzk: 200 }]);
    assert.equal(view.lines[0]?.linePriceCzk, 400);
    assert.equal(view.totalCzk, 400);
  });

  it('product gone: line dropped, stored name in dropped (FR-028)', () => {
    const view = checkBasket([line(99, 1, "Pu'er"), line(1, 1)], products);
    assert.deepEqual(view.dropped, ["Pu'er"]);
    assert.deepEqual(
      view.lines.map((l) => l.product.id),
      [1],
    );
  });

  it('stock 0: out-of-stock, no line price, not in total, amount kept, in count (FR-026)', () => {
    const view = checkBasket([line(3, 2), line(1, 1)], products);
    const [g] = view.lines;
    assert.equal(g?.status, 'out-of-stock');
    assert.equal(g?.linePriceCzk, undefined);
    assert.equal(g?.amount, 2);
    assert.equal(g?.lowered, false);
    assert.equal(view.totalCzk, 189);
    assert.equal(view.count, 3);
  });

  it('total is 0 when every line is out of stock', () => {
    const view = checkBasket([line(3, 1), line(16, 4)], products);
    assert.equal(view.totalCzk, 0);
    assert.equal(view.count, 5);
  });

  it('amount above stock: lowered to the stock (FR-020, FR-027)', () => {
    const view = checkBasket([line(14, 5)], products);
    assert.equal(view.lines[0]?.amount, 3);
    assert.equal(view.lines[0]?.lowered, true);
    assert.equal(view.lines[0]?.linePriceCzk, 3870);
    assert.equal(view.count, 3);
  });

  it('amount equal to stock is not lowered', () => {
    assert.equal(checkBasket([line(14, 3)], products).lines[0]?.lowered, false);
  });

  it('keeps the stored order', () => {
    const view = checkBasket([line(15, 1), line(1, 1), line(14, 1)], products);
    assert.deepEqual(
      view.lines.map((l) => l.product.id),
      [15, 1, 14],
    );
  });

  it('SC-003: total equals the sum of price × amount of in-stock lines, to the koruna', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      product(100 + i, `P${i}`, 1 + ((i * 7919) % 20000), i % 4 === 0 ? 0 : 1 + (i % 50)),
    );
    for (let basket = 0; basket < 12; basket++) {
      const lines = many
        .filter((_, i) => (i + basket) % 3 !== 0)
        .map((p, i) => line(p.id, 1 + ((i * 13 + basket * 5) % 60)));
      const view = checkBasket(lines, many);
      let expected = 0;
      for (const l of lines) {
        const p = many.find((x) => x.id === l.id);
        assert.ok(p);
        if (p.stock > 0) expected += p.priceCzk * Math.min(l.amount, p.stock);
      }
      assert.equal(view.totalCzk, expected, `basket ${basket}`);
    }
  });
});

describe('addToBasket (research B5)', () => {
  it('added: a new line with amount 1 at the end, name of now (FR-004)', () => {
    const result = addToBasket([line(1, 2, 'Sencha')], 14, products);
    assert.equal(result.result, 'added');
    assert.deepEqual(result.lines, [
      { id: 1, amount: 2, name: 'Sencha' },
      { id: 14, amount: 1, name: 'Cast-iron teapot' },
    ]);
    assert.equal(result.count, 3);
    assert.equal(result.product?.name, 'Cast-iron teapot');
  });

  it('added: +1 on the line that is there', () => {
    const result = addToBasket([line(1, 2), line(14, 1)], 1, products);
    assert.equal(result.result, 'added');
    assert.deepEqual(result.lines, [
      { id: 1, amount: 3, name: 'Sencha' },
      { id: 14, amount: 1, name: 'Cast-iron teapot' },
    ]);
  });

  it('teaware the same as a tea (FR-002)', () => {
    assert.equal(addToBasket([], 15, products).result, 'added');
    assert.equal(addToBasket([], 1, products).result, 'added');
  });

  it('at-limit: the basket already holds all the stock (FR-020)', () => {
    const result = addToBasket([line(15, 1, 'Yixing clay teapot')], 15, products);
    assert.equal(result.result, 'at-limit');
    assert.deepEqual(result.lines, [{ id: 15, amount: 1, name: 'Yixing clay teapot' }]);
    assert.equal(result.count, 1);
  });

  it('at-limit after a clamp: amount above stock is lowered, not raised', () => {
    const result = addToBasket([line(14, 7)], 14, products);
    assert.equal(result.result, 'at-limit');
    assert.deepEqual(result.lines, [{ id: 14, amount: 3, name: 'Cast-iron teapot' }]);
  });

  it('at-limit at 999, even with more stock', () => {
    const big = product(50, 'Bulk', 10, 5000);
    const result = addToBasket([line(50, 999)], 50, [big]);
    assert.equal(result.result, 'at-limit');
    assert.equal(result.lines[0]?.amount, 999);
  });

  it('out-of-stock: basket not changed (FR-003)', () => {
    const result = addToBasket([line(1, 1)], 3, products);
    assert.equal(result.result, 'out-of-stock');
    assert.deepEqual(result.lines, [{ id: 1, amount: 1, name: 'Sencha' }]);
  });

  it('unknown: basket not changed', () => {
    const result = addToBasket([line(1, 1)], 9999, products);
    assert.equal(result.result, 'unknown');
    assert.equal(result.product, undefined);
    assert.deepEqual(result.lines, [{ id: 1, amount: 1, name: 'Sencha' }]);
  });

  it('first applies the checkBasket rules: gone lines out, names of now', () => {
    const result = addToBasket([line(99, 1, 'Gone'), line(1, 1, 'Old')], 1, products);
    assert.deepEqual(result.lines, [{ id: 1, amount: 2, name: 'Sencha' }]);
  });

  it('keeps out-of-stock lines in the basket', () => {
    const result = addToBasket([line(3, 2)], 1, products);
    assert.deepEqual(result.lines, [
      { id: 3, amount: 2, name: 'Gyokuro' },
      { id: 1, amount: 1, name: 'Sencha' },
    ]);
    assert.equal(result.count, 3);
  });
});

describe('toStoredLines', () => {
  it('gives id, amount, and the name of now', () => {
    const view = checkBasket([line(14, 9, 'x'), line(3, 2, 'y')], products);
    assert.deepEqual(toStoredLines(view), [
      { id: 14, amount: 3, name: 'Cast-iron teapot' },
      { id: 3, amount: 2, name: 'Gyokuro' },
    ]);
  });
});
