import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Schema changes, in order. Never edit or remove a step that has shipped:
 * add a new one. PRAGMA user_version holds how many steps a file has had.
 */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE products (
     id          INTEGER PRIMARY KEY,
     kind        TEXT    NOT NULL CHECK (kind IN ('green', 'black', 'oolong', 'herbal', 'teaware')),
     name        TEXT    NOT NULL CHECK (length(trim(name)) > 0),
     description TEXT    NOT NULL,
     price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
     stock       INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
     photo       TEXT    NOT NULL
   ) STRICT`,
  // 003 Checkout. An order line keeps the name and the price of the day, so a
  // later change in the catalog does not change an order.
  `CREATE TABLE orders (
     id             INTEGER PRIMARY KEY,
     token          TEXT    NOT NULL UNIQUE CHECK (length(token) >= 22),
     created_at     TEXT    NOT NULL,
     name           TEXT    NOT NULL CHECK (length(trim(name)) > 0),
     email          TEXT    NOT NULL CHECK (email LIKE '%_@_%'),
     street         TEXT    NOT NULL CHECK (length(trim(street)) > 0),
     city           TEXT    NOT NULL CHECK (length(trim(city)) > 0),
     postal_code    TEXT    NOT NULL CHECK (length(trim(postal_code)) > 0),
     country        TEXT    NOT NULL CHECK (length(country) = 2),
     items_cents    INTEGER NOT NULL CHECK (items_cents >= 0),
     shipping_cents INTEGER NOT NULL CHECK (shipping_cents >= 0),
     total_cents    INTEGER NOT NULL CHECK (total_cents = items_cents + shipping_cents)
   ) STRICT;
   CREATE TABLE order_lines (
     order_id    INTEGER NOT NULL REFERENCES orders (id),
     product_id  INTEGER NOT NULL REFERENCES products (id),
     name        TEXT    NOT NULL,
     price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
     quantity    INTEGER NOT NULL CHECK (quantity > 0),
     PRIMARY KEY (order_id, product_id)
   ) STRICT`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function openDatabase(file: string): DatabaseSync {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}

export function schemaVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  return row.user_version;
}

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Brings the schema up to date in one transaction. For a new, empty file,
 * `onCreate` runs in the same transaction, so a file is never left half made.
 * Returns true if the file was new.
 */
export function prepareDatabase(db: DatabaseSync, onCreate?: (db: DatabaseSync) => void): boolean {
  const before = schemaVersion(db);
  if (before > SCHEMA_VERSION) {
    throw new Error(
      `The data file has schema version ${before}, but this app knows only up to ${SCHEMA_VERSION}. ` +
        'Update the app before you start it with this file.',
    );
  }
  if (before === SCHEMA_VERSION) return false;

  transaction(db, () => {
    for (const step of MIGRATIONS.slice(before)) db.exec(step);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    if (before === 0) onCreate?.(db);
  });
  return before === 0;
}
