// Every input rule of research B4, and the join rule of browser-storage.md.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_AMOUNT,
  MAX_LINES,
  MAX_NAME,
  parseAddBody,
  parseBasketBody,
} from '../../src/basket/parse-basket.ts';

const sencha = { id: 12, amount: 2, name: 'Sencha' };

function linesOf(value: unknown) {
  const parsed = parseBasketBody(value);
  assert.ok(parsed.ok, 'expected ok');
  return parsed.lines;
}

describe('parseBasketBody (research B4)', () => {
  it('has the limits of the contract', () => {
    assert.equal(MAX_LINES, 200);
    assert.equal(MAX_AMOUNT, 999);
    assert.equal(MAX_NAME, 200);
  });

  for (const [label, value] of [
    ['null', null],
    ['a string', 'lines'],
    ['a number', 3],
    ['an array', [sencha]],
    ['an object with no lines', {}],
    ['lines that is not an array', { lines: { 0: sencha } }],
    ['lines that is a string', { lines: '[]' }],
  ] as const) {
    it(`a body that is ${label} is bad`, () => {
      assert.deepEqual(parseBasketBody(value), { ok: false });
    });
  }

  it('more than 200 lines is bad, 200 lines is fine', () => {
    const make = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: i + 1, amount: 1, name: `T${i + 1}` }));
    assert.deepEqual(parseBasketBody({ lines: make(201) }), { ok: false });
    assert.equal(linesOf({ lines: make(200) }).length, 200);
  });

  it('an empty basket is fine', () => {
    assert.deepEqual(linesOf({ lines: [] }), []);
  });

  it('a good line passes, with only id, amount, and name', () => {
    assert.deepEqual(linesOf({ lines: [{ ...sencha, price: 1, stock: 99 }] }), [sencha]);
  });

  const badIds = [0, -1, 1.5, '2', null, undefined, Number.NaN, Number.POSITIVE_INFINITY, true];
  for (const id of badIds) {
    it(`drops a line with id ${String(id)}, with no note`, () => {
      assert.deepEqual(
        linesOf({
          lines: [
            { ...sencha, id },
            { id: 1, amount: 1, name: 'A' },
          ],
        }),
        [{ id: 1, amount: 1, name: 'A' }],
      );
    });
  }

  const badAmounts = [0, -1, 1.5, '2', null, undefined, 1000, Number.NaN];
  for (const amount of badAmounts) {
    it(`drops a line with amount ${String(amount)}`, () => {
      assert.deepEqual(linesOf({ lines: [{ ...sencha, amount }] }), []);
    });
  }

  it('accepts amounts 1 and 999', () => {
    assert.deepEqual(linesOf({ lines: [{ ...sencha, amount: 1 }] }), [{ ...sencha, amount: 1 }]);
    assert.deepEqual(linesOf({ lines: [{ ...sencha, amount: 999 }] }), [
      { ...sencha, amount: 999 },
    ]);
  });

  it('drops a line with a bad name', () => {
    for (const name of [null, undefined, 12, ['Sencha'], 'x'.repeat(201)]) {
      assert.deepEqual(linesOf({ lines: [{ ...sencha, name }] }), [], String(name));
    }
  });

  it('accepts a name of 200 characters, and an empty name (memory mode, research B9)', () => {
    const long = 'x'.repeat(200);
    assert.deepEqual(linesOf({ lines: [{ ...sencha, name: long }] }), [{ ...sencha, name: long }]);
    assert.deepEqual(linesOf({ lines: [{ ...sencha, name: '' }] }), [{ ...sencha, name: '' }]);
  });

  it('drops a line that is not an object', () => {
    assert.deepEqual(linesOf({ lines: [null, 'x', 3, [12, 2], sencha] }), [sencha]);
  });

  it('joins two lines with one id at the place of the first, amounts added (FR-004)', () => {
    const lines = linesOf({
      lines: [
        { id: 1, amount: 1, name: 'Teapot' },
        { id: 12, amount: 2, name: 'Sencha' },
        { id: 1, amount: 3, name: 'Teapot again' },
      ],
    });
    assert.deepEqual(lines, [
      { id: 1, amount: 4, name: 'Teapot' },
      { id: 12, amount: 2, name: 'Sencha' },
    ]);
  });

  it('caps a joined amount at 999', () => {
    assert.deepEqual(
      linesOf({
        lines: [
          { ...sencha, amount: 900 },
          { ...sencha, amount: 200 },
        ],
      }),
      [{ ...sencha, amount: 999 }],
    );
  });
});

describe('parseAddBody (research B4)', () => {
  it('a good body gives lines and productId', () => {
    assert.deepEqual(parseAddBody({ lines: [sencha], productId: 1 }), {
      ok: true,
      lines: [sencha],
      productId: 1,
    });
  });

  for (const productId of [0, -1, 1.5, '1', null, undefined, Number.NaN]) {
    it(`productId ${String(productId)} is bad`, () => {
      assert.deepEqual(parseAddBody({ lines: [], productId }), { ok: false });
    });
  }

  it('bad lines are bad for add too', () => {
    assert.deepEqual(parseAddBody({ productId: 1 }), { ok: false });
    assert.deepEqual(parseAddBody(null), { ok: false });
  });
});
