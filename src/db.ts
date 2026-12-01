import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Db = DatabaseSync;

// Each migration runs once, in order. The number of migrations that ran is
// kept in PRAGMA user_version. Never edit a migration that has shipped:
// add a new one at the end.
const MIGRATIONS: string[] = [
  // 1: the whole first schema
  `
  CREATE TABLE images (
    id INTEGER PRIMARY KEY,
    content_type TEXT NOT NULL,
    data BLOB NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE products (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image_id INTEGER REFERENCES images(id) ON DELETE SET NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX products_kind ON products(kind, name);

  -- A product has one variant without a size (teapots, cups),
  -- or one variant per size in grams (teas).
  CREATE TABLE variants (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    size_grams INTEGER,
    price_cents INTEGER NOT NULL CHECK (price_cents > 0),
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
  );
  CREATE UNIQUE INDEX variants_product_size ON variants(product_id, IFNULL(size_grams, 0));

  CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'shipped', 'cancelled')),
    customer_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    address_line1 TEXT NOT NULL,
    address_line2 TEXT NOT NULL DEFAULT '',
    postal_code TEXT NOT NULL,
    city TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    subtotal_cents INTEGER NOT NULL,
    shipping_cents INTEGER NOT NULL,
    total_cents INTEGER NOT NULL,
    currency TEXT NOT NULL,
    payment_provider TEXT NOT NULL,
    payment_ref TEXT,
    payment_url TEXT,
    -- When an unpaid order gives its stock back. NULL = never (payment is on its way).
    expires_at TEXT,
    admin_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    paid_at TEXT,
    shipped_at TEXT,
    cancelled_at TEXT
  );
  CREATE INDEX orders_status ON orders(status, created_at);
  CREATE INDEX orders_payment_ref ON orders(payment_ref);

  CREATE TABLE order_lines (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    size_grams INTEGER,
    unit_price_cents INTEGER NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    line_total_cents INTEGER NOT NULL
  );
  CREATE INDEX order_lines_order ON order_lines(order_id);

  CREATE TABLE emails (
    id INTEGER PRIMARY KEY,
    order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    to_addr TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL,
    sent_at TEXT
  );
  CREATE INDEX emails_status ON emails(status);
  CREATE UNIQUE INDEX emails_once ON emails(order_id, kind, to_addr);

  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // 2: a paid order that we cancel gets its money back
  `
  ALTER TABLE orders ADD COLUMN refund_ref TEXT;
  ALTER TABLE orders ADD COLUMN refunded_cents INTEGER;
  ALTER TABLE orders ADD COLUMN refunded_at TEXT;
  `,
  // 3: the payment service accepted a refund, but it failed later (for example a closed card)
  `
  ALTER TABLE orders ADD COLUMN refund_failed_at TEXT;
  `,
  // 4: the carrier's tracking number, or a link to follow the parcel. Empty when there is none.
  `
  ALTER TABLE orders ADD COLUMN tracking TEXT NOT NULL DEFAULT '';
  `,
];

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
  if (path !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
  }
  migrate(db);
  return db;
}

export function migrate(db: Db): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

export function schemaVersion(db: Db): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}

/** Run fn in one transaction. Nested calls join the outer transaction. */
export function transaction<T>(db: Db, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw err;
  }
}

/** A copy of the whole database, safe while the store runs. */
export function backupTo(db: Db, targetPath: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  db.prepare("VACUUM INTO ?").run(targetPath);
}

export function nowIso(clock: () => Date): string {
  return clock().toISOString();
}
