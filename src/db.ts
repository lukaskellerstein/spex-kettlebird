import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { KINDS, type Kind } from './catalog.ts';

const ROOT = resolve(import.meta.dirname, '..');

export const DEFAULT_DB_PATH = join(ROOT, 'data', 'kettlebird.db');
export const DEFAULT_SEED_PATH = join(ROOT, 'seed', 'products.json');

export interface SeedProduct {
  kind: Kind;
  name: string;
  description: string;
  image: string;
  price_halere: number;
  stock: number;
}

const kindList = KINDS.map((k) => `'${k.kind}'`).join(', ');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id           INTEGER PRIMARY KEY,
  kind         TEXT    NOT NULL CHECK (kind IN (${kindList})),
  name         TEXT    NOT NULL,
  description  TEXT    NOT NULL,
  image        TEXT    NOT NULL,
  price_halere INTEGER NOT NULL CHECK (price_halere >= 0),
  stock        INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
);
`;

export interface OpenDbOptions {
  /** Path to the SQLite file. Defaults to DB_PATH env, else data/kettlebird.db. */
  path?: string;
  /** Path to the seed JSON. Defaults to seed/products.json. */
  seedPath?: string;
}

/** Opens (and creates if needed) the store database, then seeds it if it has no products. */
export function openDb(options: OpenDbOptions = {}): DatabaseSync {
  const path = options.path ?? process.env.DB_PATH ?? DEFAULT_DB_PATH;
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });

  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  seedIfEmpty(db, options.seedPath ?? DEFAULT_SEED_PATH);
  return db;
}

/** Inserts the seed products only when the products table is empty. Returns how many were inserted. */
export function seedIfEmpty(db: DatabaseSync, seedPath: string = DEFAULT_SEED_PATH): number {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM products').get() as { count: number };
  if (count > 0) return 0;

  const products = JSON.parse(readFileSync(seedPath, 'utf8')) as SeedProduct[];
  const insert = db.prepare(
    'INSERT INTO products (kind, name, description, image, price_halere, stock) VALUES (?, ?, ?, ?, ?, ?)',
  );
  db.exec('BEGIN');
  try {
    for (const p of products) {
      insert.run(p.kind, p.name, p.description, p.image, p.price_halere, p.stock);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return products.length;
}
