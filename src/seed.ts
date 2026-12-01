import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { isKind, type Product } from './catalog.ts';

export type SeedItem = Omit<Product, 'id'>;

/** Reads the sample catalog that fills a new data file. */
export function loadSeed(file: string): SeedItem[] {
  const data: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(data)) throw new Error(`${file}: expected a list of items.`);
  return data.map((item: unknown, i) => checkItem(item, `${file}, item ${i + 1}`));
}

function checkItem(item: unknown, where: string): SeedItem {
  const it = (item ?? {}) as Record<string, unknown>;
  const text = (key: string): string => {
    const value = it[key];
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`${where}: "${key}" must be text.`);
    return value;
  };
  const count = (key: string): number => {
    const value = it[key];
    if (!Number.isInteger(value) || (value as number) < 0) {
      throw new Error(`${where}: "${key}" must be a whole number, 0 or more.`);
    }
    return value as number;
  };
  if (!isKind(it.kind)) throw new Error(`${where}: unknown kind "${String(it.kind)}".`);
  return {
    kind: it.kind,
    name: text('name'),
    description: text('description'),
    priceCents: count('priceCents'),
    stock: count('stock'),
    photo: text('photo'),
  };
}

export function insertProducts(db: DatabaseSync, items: readonly SeedItem[]): void {
  const insert = db.prepare(
    `INSERT INTO products (kind, name, description, price_cents, stock, photo)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const item of items) {
    insert.run(item.kind, item.name, item.description, item.priceCents, item.stock, item.photo);
  }
}
