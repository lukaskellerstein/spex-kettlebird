// What the store page shows, before it becomes HTML
// (FR-002, FR-004, FR-015, research R9).
import { GROUPS, type GroupCode } from './groups.ts';
import type { Product } from './product.ts';

export type StorePageGroup = {
  code: GroupCode;
  heading: string;
  products: Product[];
};

export type StorePage = {
  /** The groups that have products, in the order of FR-002. Empty when the store has no products. */
  groups: StorePageGroup[];
};

/** SQLite sorts by bytes. This sorts the English way: case and accents do not count, numbers by value. */
const byName = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

export function buildStorePage(products: readonly Product[]): StorePage {
  const groups: StorePageGroup[] = [];
  for (const group of GROUPS) {
    const inGroup = products
      .filter((p) => p.groupCode === group.code)
      .sort((a, b) => byName.compare(a.name, b.name) || a.id - b.id);
    if (inGroup.length > 0) {
      groups.push({ code: group.code, heading: group.heading, products: inGroup });
    }
  }
  return { groups };
}
