import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GroupCode } from '../../src/catalog/groups.ts';
import { buildStorePage } from '../../src/catalog/page-model.ts';
import type { Product } from '../../src/catalog/product.ts';

let nextId = 1;
function product(name: string, groupCode: GroupCode, id = nextId++): Product {
  return { id, groupCode, name, shortText: 'Text.', priceCzk: 189, stock: 1, hasPhoto: false };
}

describe('buildStorePage', () => {
  it('puts the groups in the order of FR-002, whatever the input order', () => {
    const page = buildStorePage([
      product('Cup', 'teaware'),
      product('Mint', 'herbal'),
      product('Tie Guan Yin', 'oolong'),
      product('Assam', 'black'),
      product('Sencha', 'green'),
    ]);
    assert.deepEqual(
      page.groups.map((g) => [g.code, g.heading]),
      [
        ['green', 'Green tea'],
        ['black', 'Black tea'],
        ['oolong', 'Oolong tea'],
        ['herbal', 'Herbal tea'],
        ['teaware', 'Teapots and cups'],
      ],
    );
  });

  it('leaves out a group with no products (FR-015)', () => {
    const page = buildStorePage([product('Sencha', 'green'), product('Mint', 'herbal')]);
    assert.deepEqual(
      page.groups.map((g) => g.code),
      ['green', 'herbal'],
    );
  });

  it('no products at all gives no groups', () => {
    assert.deepEqual(buildStorePage([]), { groups: [] });
  });

  it('sorts names with the English collator (FR-004, research R9)', () => {
    const page = buildStorePage(
      ['sencha', 'Bancha', 'Gyokuro', 'Matcha 抹茶'].map((n) => product(n, 'green')),
    );
    assert.deepEqual(
      page.groups[0]?.products.map((p) => p.name),
      ['Bancha', 'Gyokuro', 'Matcha 抹茶', 'sencha'],
    );
  });

  it('sorts numbers in names by value', () => {
    const page = buildStorePage([product('Tea 10', 'green'), product('Tea 2', 'green')]);
    assert.deepEqual(
      page.groups[0]?.products.map((p) => p.name),
      ['Tea 2', 'Tea 10'],
    );
  });

  it('equal names keep the order of their id', () => {
    const page = buildStorePage([
      product('Sencha', 'green', 30),
      product('sencha', 'green', 10),
      product('SENCHA', 'green', 20),
    ]);
    assert.deepEqual(
      page.groups[0]?.products.map((p) => p.id),
      [10, 20, 30],
    );
  });
});
