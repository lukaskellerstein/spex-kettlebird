// The whole store lives in one SQLite file. This module opens it and keeps the
// schema up to date. Each entry in MIGRATIONS runs once, in order; the file
// remembers how many ran in `PRAGMA user_version`. Never edit a migration that
// has shipped. Add a new one at the end instead.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

export type Param = SQLInputValue;

const MIGRATIONS: string[] = [
  // 1: the store, the back office, and sizes.
  `
  CREATE TABLE categories (
    id        INTEGER PRIMARY KEY,
    name      TEXT NOT NULL,
    slug      TEXT NOT NULL UNIQUE,
    has_sizes INTEGER NOT NULL DEFAULT 0,  -- 1: teas, sold in 50 g / 100 g / 250 g
    sort      INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE photos (
    id         INTEGER PRIMARY KEY,
    mime       TEXT NOT NULL,
    data       BLOB NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE products (
    id          INTEGER PRIMARY KEY,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    name        TEXT NOT NULL,
    slug        TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    photo_id    INTEGER REFERENCES photos(id),
    hidden      INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );

  -- What a customer puts in the basket. A tea has one row per size.
  -- A teapot or a cup has one row with size_grams = 0.
  CREATE TABLE variants (
    id         INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id),
    size_grams INTEGER NOT NULL DEFAULT 0,
    price      INTEGER NOT NULL CHECK (price >= 0),  -- in cents, VAT included
    stock      INTEGER NOT NULL DEFAULT 0,
    active     INTEGER NOT NULL DEFAULT 1,
    UNIQUE (product_id, size_grams)
  );

  -- pending:   created at checkout, stock is reserved, waiting for the payment
  -- paid:      paid, waiting for us to ship
  -- shipped:   done
  -- cancelled: the payment did not happen, stock went back
  CREATE TABLE orders (
    id               INTEGER PRIMARY KEY,
    token            TEXT NOT NULL UNIQUE,
    status           TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'shipped', 'cancelled')),
    name             TEXT NOT NULL,
    email            TEXT NOT NULL,
    phone            TEXT NOT NULL DEFAULT '',
    address1         TEXT NOT NULL,
    address2         TEXT NOT NULL DEFAULT '',
    city             TEXT NOT NULL,
    postcode         TEXT NOT NULL,
    country          TEXT NOT NULL,
    note             TEXT NOT NULL DEFAULT '',
    currency         TEXT NOT NULL,
    subtotal         INTEGER NOT NULL,
    shipping         INTEGER NOT NULL,
    total            INTEGER NOT NULL,
    payment_provider TEXT NOT NULL,
    payment_ref      TEXT,
    tracking         TEXT NOT NULL DEFAULT '',
    problem          TEXT NOT NULL DEFAULT '',
    created_at       TEXT NOT NULL,
    paid_at          TEXT,
    shipped_at       TEXT,
    cancelled_at     TEXT
  );
  CREATE INDEX orders_by_status ON orders (status, created_at);
  CREATE INDEX orders_by_payment_ref ON orders (payment_ref);

  -- A copy of name, size and price at the time of the order, so that later
  -- changes to a product do not change old orders.
  CREATE TABLE order_items (
    id           INTEGER PRIMARY KEY,
    order_id     INTEGER NOT NULL REFERENCES orders(id),
    variant_id   INTEGER REFERENCES variants(id),
    product_name TEXT NOT NULL,
    size_grams   INTEGER NOT NULL DEFAULT 0,
    unit_price   INTEGER NOT NULL,
    quantity     INTEGER NOT NULL CHECK (quantity > 0)
  );
  CREATE INDEX order_items_by_order ON order_items (order_id);

  -- Outbox: every email is written here first and sent by a background loop,
  -- so a mail server problem never loses an order confirmation.
  CREATE TABLE emails (
    id              INTEGER PRIMARY KEY,
    order_id        INTEGER REFERENCES orders(id),
    kind            TEXT NOT NULL,
    to_addr         TEXT NOT NULL,
    subject         TEXT NOT NULL,
    body            TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT NOT NULL,
    sent_at         TEXT,
    last_error      TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX emails_unsent ON emails (sent_at, next_attempt_at);

  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf       TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  INSERT INTO categories (name, slug, has_sizes, sort) VALUES
    ('Green tea',  'green',   1, 10),
    ('Black tea',  'black',   1, 20),
    ('Oolong',     'oolong',  1, 30),
    ('Herbal tea', 'herbal',  1, 40),
    ('Teapots',    'teapots', 0, 50),
    ('Cups',       'cups',    0, 60);

  INSERT INTO settings (key, value) VALUES
    ('shipping_fee', '490'),
    ('free_shipping_from', '5000'),
    ('info_text', 'Kettlebird is a small family tea shop.

Write to us at any time. We answer every email ourselves.

Replace this text in the back office, under Settings: who you are, how to reach you, how long shipping takes, and how a customer can return an order.');
  `,

  // 2: cancel a paid order. It becomes 'cancelled' with refunded_at set:
  // the money went back to the customer, and so did the stock.
  `
  ALTER TABLE orders ADD COLUMN refunded_at TEXT;
  ALTER TABLE orders ADD COLUMN refund_ref  TEXT;
  `,
];

export class Db {
  readonly sqlite: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  private txDepth = 0;

  constructor(file: string) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.sqlite = new DatabaseSync(file);
    // Plain rollback journal: at rest, the store is exactly one file.
    this.sqlite.exec('PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  private migrate(): void {
    const row = this.sqlite.prepare('PRAGMA user_version').get() as { user_version: number };
    for (let v = row.user_version; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.sqlite.exec(MIGRATIONS[v]!);
        this.sqlite.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  private stmt(sql: string): StatementSync {
    let s = this.statements.get(sql);
    if (!s) {
      s = this.sqlite.prepare(sql);
      this.statements.set(sql, s);
    }
    return s;
  }

  get<T>(sql: string, ...params: Param[]): T | undefined {
    return this.stmt(sql).get(...params) as T | undefined;
  }

  all<T>(sql: string, ...params: Param[]): T[] {
    return this.stmt(sql).all(...params) as T[];
  }

  run(sql: string, ...params: Param[]): { changes: number; id: number } {
    const r = this.stmt(sql).run(...params);
    return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
  }

  /** Runs fn in one transaction. fn must be synchronous. */
  tx<T>(fn: () => T): T {
    if (this.txDepth > 0) return fn();
    this.sqlite.exec('BEGIN IMMEDIATE');
    this.txDepth++;
    try {
      const result = fn();
      this.sqlite.exec('COMMIT');
      return result;
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    } finally {
      this.txDepth--;
    }
  }

  setting(key: string): string {
    return this.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value ?? '';
  }

  setSetting(key: string, value: string): void {
    this.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      key,
      value,
    );
  }

  close(): void {
    this.sqlite.close();
  }
}

export function now(): string {
  return new Date().toISOString();
}
