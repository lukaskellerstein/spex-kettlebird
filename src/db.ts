import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

/**
 * Schema migrations. Each entry runs once, in order; PRAGMA user_version
 * remembers how many have run. Never edit an entry that has shipped — append.
 * All money columns hold haléře (CZK × 100) as integers.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE admins (
    id            INTEGER PRIMARY KEY,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    admin_id   INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  -- AUTOINCREMENT: an id is never used twice, so a photo URL can be cached forever.
  CREATE TABLE photos (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    mime       TEXT NOT NULL,
    data       BLOB NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE products (
    id          INTEGER PRIMARY KEY,
    category    TEXT NOT NULL CHECK (category IN ('green','black','oolong','herbal','teapot','cup')),
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    photo_id    INTEGER REFERENCES photos(id) ON DELETE SET NULL,
    visible     INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );

  -- A tea has one row per size (50, 100, 250 g). A teapot or cup has one row with size_grams NULL.
  CREATE TABLE variants (
    id          INTEGER PRIMARY KEY,
    product_id  INTEGER NOT NULL REFERENCES products(id),
    size_grams  INTEGER CHECK (size_grams IS NULL OR size_grams IN (50,100,250)),
    price       INTEGER NOT NULL CHECK (price >= 0),
    stock       INTEGER NOT NULL CHECK (stock >= 0),
    active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    UNIQUE (product_id, size_grams)
  );
  CREATE UNIQUE INDEX variants_one_unsized ON variants(product_id) WHERE size_grams IS NULL;

  CREATE TABLE orders (
    id             INTEGER PRIMARY KEY,
    public_token   TEXT NOT NULL UNIQUE,
    -- Random id of the checkout form. A second submit of the same form finds this order.
    checkout_id    TEXT UNIQUE,
    status         TEXT NOT NULL CHECK (status IN ('pending_payment','paid','shipped','cancelled')),
    customer_name  TEXT NOT NULL,
    email          TEXT NOT NULL,
    street         TEXT NOT NULL,
    city           TEXT NOT NULL,
    postal_code    TEXT NOT NULL,
    items_total    INTEGER NOT NULL,
    shipping       INTEGER NOT NULL,
    total          INTEGER NOT NULL,
    currency       TEXT NOT NULL DEFAULT 'CZK',
    payment_provider TEXT NOT NULL,
    payment_id     TEXT,
    payment_url    TEXT,
    attention      TEXT,
    cancel_reason  TEXT,
    created_at     TEXT NOT NULL,
    paid_at        TEXT,
    shipped_at     TEXT,
    shipped_by     INTEGER REFERENCES admins(id),
    cancelled_at   TEXT
  );
  CREATE INDEX orders_by_status ON orders(status, created_at);
  CREATE UNIQUE INDEX orders_by_payment ON orders(payment_provider, payment_id);

  CREATE TABLE order_items (
    id           INTEGER PRIMARY KEY,
    order_id     INTEGER NOT NULL REFERENCES orders(id),
    variant_id   INTEGER NOT NULL REFERENCES variants(id),
    product_name TEXT NOT NULL,
    size_grams   INTEGER,
    unit_price   INTEGER NOT NULL,
    quantity     INTEGER NOT NULL CHECK (quantity > 0)
  );
  CREATE INDEX order_items_by_order ON order_items(order_id);

  -- State of the fake payment provider. A real provider keeps this on its own servers.
  CREATE TABLE fake_payments (
    id          TEXT PRIMARY KEY,
    amount      INTEGER NOT NULL,
    currency    TEXT NOT NULL,
    description TEXT NOT NULL,
    return_url  TEXT NOT NULL,
    notify_url  TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('pending','paid','failed','cancelled')),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  `,
  `
  -- Small store-wide values, for example the seller details (key 'seller', JSON).
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- The version of the terms (obchodní podmínky) that the customer accepted at checkout.
  ALTER TABLE orders ADD COLUMN terms_version TEXT;

  -- A customer withdraws from the contract (odstoupení od smlouvy) through the online form.
  CREATE TABLE withdrawals (
    id          INTEGER PRIMARY KEY,
    -- Random id of the confirm form. A second submit of the same form finds this row.
    form_id     TEXT UNIQUE,
    order_id    INTEGER NOT NULL REFERENCES orders(id),
    name        TEXT NOT NULL,
    email       TEXT NOT NULL,
    items_note  TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL,
    handled_at  TEXT,
    handled_by  INTEGER REFERENCES admins(id)
  );
  CREATE INDEX withdrawals_by_order ON withdrawals(order_id);
  CREATE INDEX withdrawals_open ON withdrawals(handled_at, created_at);
  `,
];

export function openDb(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    tx(db, () => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

/** Runs fn in one transaction. A nested call joins the outer transaction. */
export function tx<T>(db: Db, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Writes a consistent copy of the whole database to target (one file). */
export function backupTo(db: Db, target: string): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  db.prepare('VACUUM INTO ?').run(target);
}

export function nowIso(): string {
  return new Date().toISOString();
}
