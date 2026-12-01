import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { groupByKind, isInStock, listProducts } from '../src/catalog.ts';
import { item, memoryStore, product } from './helpers.ts';

describe('groupByKind', () => {
  test('puts the groups in store order and leaves out empty groups', () => {
    const groups = groupByKind([
      product({ id: 1, kind: 'teaware', name: 'Cup' }),
      product({ id: 2, kind: 'herbal', name: 'Mint' }),
      product({ id: 3, kind: 'green', name: 'Sencha' }),
      product({ id: 4, kind: 'green', name: 'Bancha' }),
    ]);
    assert.deepEqual(
      groups.map((g) => [g.title, g.products.map((p) => p.name)]),
      [
        ['Green tea', ['Sencha', 'Bancha']],
        ['Herbal tea', ['Mint']],
        ['Teapots and cups', ['Cup']],
      ],
    );
  });

  test('gives no groups for no products', () => {
    assert.deepEqual(groupByKind([]), []);
  });
});

describe('listProducts', () => {
  test('lists what is in stock first, then by name', () => {
    const db = memoryStore([
      item({ name: 'sencha', stock: 3 }),
      item({ name: 'Bancha', stock: 0 }),
      item({ name: 'Matcha', stock: 1 }),
      item({ name: 'Anji', stock: 0 }),
    ]);
    assert.deepEqual(
      listProducts(db).map((p) => p.name),
      ['Matcha', 'sencha', 'Anji', 'Bancha'],
    );
  });

  test('gives the fields of the page', () => {
    const db = memoryStore([item()]);
    assert.deepEqual(
      listProducts(db).map((row) => ({ ...row })),
      [{ id: 1, ...item() }],
    );
  });
});

test('isInStock is true for one or more', () => {
  assert.equal(isInStock(product({ stock: 0 })), false);
  assert.equal(isInStock(product({ stock: 1 })), true);
});
