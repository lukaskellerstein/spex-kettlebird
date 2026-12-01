import type { DatabaseSync } from 'node:sqlite';
import type { Product } from '../src/catalog.ts';
import { openDatabase, prepareDatabase } from '../src/db.ts';
import { insertProducts, type SeedItem } from '../src/seed.ts';

/** A ready, in-memory store with the given items. */
export function memoryStore(items: readonly SeedItem[] = []): DatabaseSync {
  const db = openDatabase(':memory:');
  prepareDatabase(db, (db) => insertProducts(db, items));
  return db;
}

export function item(overrides: Partial<SeedItem> = {}): SeedItem {
  return {
    kind: 'green',
    name: 'Sencha',
    description: 'A fresh green tea.',
    priceCents: 18900,
    stock: 10,
    photo: 'sencha.svg',
    ...overrides,
  };
}

export function product(overrides: Partial<Product> = {}): Product {
  return { id: 1, ...item(), ...overrides };
}
