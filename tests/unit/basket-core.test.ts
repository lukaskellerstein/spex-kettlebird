// The pure browser part of the basket (research B12): node:test imports the
// browser file directly. Storage is a fake object.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as core from '../../public/basket-core.js';
import { itemCount, storeClosed } from '../../src/messages.ts';

type Fake = {
  data: Map<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function fakeStorage(initial: Record<string, string> = {}): Fake {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function throwing(on: 'getItem' | 'setItem' | 'removeItem'): Fake {
  const storage = fakeStorage();
  storage[on] = () => {
    throw new Error('SecurityError');
  };
  return storage;
}

const stored = (value: unknown) => fakeStorage({ 'kettlebird.basket': JSON.stringify(value) });

describe('basket-core: keys and copied texts', () => {
  it('uses the keys of browser-storage.md', () => {
    assert.equal(core.STORAGE_KEY, 'kettlebird.basket');
    assert.equal(core.TEST_KEY, 'kettlebird.test');
  });

  it('CLOSED_TEXT equals storeClosed() of src/messages.ts', () => {
    assert.equal(core.CLOSED_TEXT, storeClosed());
  });

  it('itemCountText equals itemCount of src/messages.ts', () => {
    for (const n of [0, 1, 2, 57]) assert.equal(core.itemCountText(n), itemCount(n));
  });
});

describe('basket-core: read rules (browser-storage.md)', () => {
  it('no key → empty basket', () => {
    assert.deepEqual(core.readBasket(fakeStorage()), []);
  });

  for (const [label, text] of [
    ['not JSON', 'not json'],
    ['JSON null', 'null'],
    ['a number', '3'],
    ['an array', '[]'],
    ['v is 2', '{"v":2,"lines":[{"id":1,"amount":1,"name":"A"}]}'],
    ['v is missing', '{"lines":[{"id":1,"amount":1,"name":"A"}]}'],
    ['lines not an array', '{"v":1,"lines":{}}'],
  ]) {
    it(`${label} → empty basket, no throw`, () => {
      assert.deepEqual(core.readBasket(fakeStorage({ 'kettlebird.basket': text })), []);
    });
  }

  it('a storage that throws on read → empty basket', () => {
    assert.deepEqual(core.readBasket(throwing('getItem')), []);
  });

  it('a good basket reads back with only id, amount, name', () => {
    const lines = core.readBasket(
      stored({ v: 1, lines: [{ id: 12, amount: 2, name: 'Sencha', price: 189 }] }),
    );
    assert.deepEqual(lines, [{ id: 12, amount: 2, name: 'Sencha' }]);
  });

  it('a bad line is dropped, the rest kept', () => {
    const lines = core.readBasket(
      stored({
        v: 1,
        lines: [
          { id: 0, amount: 1, name: 'A' },
          { id: 2, amount: 1000, name: 'B' },
          { id: 3, amount: 1.5, name: 'C' },
          { id: 4, amount: 1, name: 5 },
          { id: 5, amount: 1, name: 'x'.repeat(201) },
          null,
          { id: 6, amount: 2, name: 'Good' },
        ],
      }),
    );
    assert.deepEqual(lines, [{ id: 6, amount: 2, name: 'Good' }]);
  });

  it('two lines with one id join, amounts added up to 999', () => {
    const lines = core.readBasket(
      stored({
        v: 1,
        lines: [
          { id: 1, amount: 2, name: 'A' },
          { id: 2, amount: 1, name: 'B' },
          { id: 1, amount: 3, name: 'A' },
          { id: 2, amount: 999, name: 'B' },
        ],
      }),
    );
    assert.deepEqual(lines, [
      { id: 1, amount: 5, name: 'A' },
      { id: 2, amount: 999, name: 'B' },
    ]);
  });
});

describe('basket-core: write', () => {
  it('writes exactly {"v":1,"lines":[…]} with only id, amount, name', () => {
    const storage = fakeStorage();
    core.writeBasket(storage, [
      { id: 12, amount: 2, name: 'Sencha' },
      // @ts-expect-error an extra field must not be stored
      { id: 1, amount: 1, name: 'Cast-iron teapot', priceCzk: 1290 },
    ]);
    assert.equal(
      storage.data.get('kettlebird.basket'),
      '{"v":1,"lines":[{"id":12,"amount":2,"name":"Sencha"},{"id":1,"amount":1,"name":"Cast-iron teapot"}]}',
    );
  });

  it('an empty basket writes {"v":1,"lines":[]}', () => {
    const storage = fakeStorage();
    core.writeBasket(storage, []);
    assert.equal(storage.data.get('kettlebird.basket'), '{"v":1,"lines":[]}');
  });

  it('a write that throws, throws (the page switches to memory mode)', () => {
    assert.throws(() => core.writeBasket(throwing('setItem'), []));
  });
});

describe('basket-core: storage test (research B9)', () => {
  it('true for a storage that works, and leaves no test key', () => {
    const storage = fakeStorage();
    assert.equal(core.storageWorks(storage), true);
    assert.equal(storage.data.has('kettlebird.test'), false);
  });

  for (const on of ['getItem', 'setItem', 'removeItem'] as const) {
    it(`false when ${on} throws`, () => {
      assert.equal(core.storageWorks(throwing(on)), false);
    });
  }

  it('false when the read gives back another value', () => {
    const storage = fakeStorage();
    storage.getItem = () => null;
    assert.equal(core.storageWorks(storage), false);
  });

  it('false when there is no storage at all', () => {
    assert.equal(core.storageWorks(null), false);
  });
});

describe('basket-core: amount checks (FR-021)', () => {
  for (const text of ['1', '9', '10', '999', '42']) {
    it(`"${text}" is a good amount`, () => assert.equal(core.isValidAmountText(text), true));
  }
  for (const text of ['0', '-2', '1.5', 'abc', '', '1000', ' 3', '3 ', '01', '1e2', '+1']) {
    it(`"${text}" is not a good amount`, () => assert.equal(core.isValidAmountText(text), false));
  }
});

describe('basket-core: change the lines', () => {
  const lines = [
    { id: 12, amount: 2, name: 'Sencha' },
    { id: 1, amount: 1, name: 'Cast-iron teapot' },
  ];

  it('setAmount changes one line and keeps the order', () => {
    assert.deepEqual(core.setAmount(lines, 1, 5), [
      { id: 12, amount: 2, name: 'Sencha' },
      { id: 1, amount: 5, name: 'Cast-iron teapot' },
    ]);
    assert.equal(lines[1]?.amount, 1, 'the input does not change');
  });

  it('setAmount keeps the amount between 1 and 999', () => {
    assert.equal(core.setAmount(lines, 12, 0)[0]?.amount, 1);
    assert.equal(core.setAmount(lines, 12, 5000)[0]?.amount, 999);
  });

  it('setAmount on an unknown id changes nothing', () => {
    assert.deepEqual(core.setAmount(lines, 77, 3), lines);
  });

  it('removeLine takes one line out', () => {
    assert.deepEqual(core.removeLine(lines, 12), [{ id: 1, amount: 1, name: 'Cast-iron teapot' }]);
    assert.equal(lines.length, 2, 'the input does not change');
  });

  it('countItems adds all amounts', () => {
    assert.equal(core.countItems([]), 0);
    assert.equal(core.countItems(lines), 3);
  });
});

describe('basket-core: memory mode link (research B9)', () => {
  it('encodeHash gives b=id.amount joined by commas', () => {
    assert.equal(
      core.encodeHash([
        { id: 12, amount: 2, name: 'Sencha' },
        { id: 1, amount: 1, name: 'Teapot' },
      ]),
      'b=12.2,1.1',
    );
    assert.equal(core.encodeHash([]), 'b=');
  });

  it('decodeHash reads it back with empty names', () => {
    assert.deepEqual(core.decodeHash('#b=12.2,1.1'), [
      { id: 12, amount: 2, name: '' },
      { id: 1, amount: 1, name: '' },
    ]);
    assert.deepEqual(core.decodeHash('b=12.2'), [{ id: 12, amount: 2, name: '' }]);
  });

  it('decodeHash drops bad parts and joins ids', () => {
    assert.deepEqual(core.decodeHash('#b=12.2,x.1,3,0.1,4.0,5.1000,6.1.5,12.1,7.3'), [
      { id: 12, amount: 3, name: '' },
      { id: 7, amount: 3, name: '' },
    ]);
  });

  it('decodeHash of no basket part gives an empty basket', () => {
    for (const hash of ['', '#', '#top', '#b=', 'b']) {
      assert.deepEqual(core.decodeHash(hash), [], hash);
    }
  });
});
