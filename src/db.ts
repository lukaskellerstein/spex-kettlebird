import { DatabaseSync } from "node:sqlite";
import { KINDS, SIZES, moveTeasToSizes } from "./products.ts";

const kindList = KINDS.map((k) => `'${k}'`).join(", ");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id            INTEGER PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL CHECK (kind IN (${kindList})),
  name          TEXT NOT NULL,
  photo         TEXT NOT NULL,
  text          TEXT NOT NULL,
  price_hellers INTEGER NOT NULL CHECK (price_hellers >= 0),
  stock         INTEGER NOT NULL CHECK (stock >= 0),
  hidden        INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1))
);

CREATE TABLE IF NOT EXISTS product_sizes (
  product_id    INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  grams         INTEGER NOT NULL CHECK (grams IN (${SIZES.join(", ")})),
  price_hellers INTEGER NOT NULL CHECK (price_hellers >= 0),
  stock         INTEGER NOT NULL CHECK (stock >= 0),
  PRIMARY KEY (product_id, grams)
);

CREATE TABLE IF NOT EXISTS orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  status           TEXT NOT NULL DEFAULT 'new',
  name             TEXT NOT NULL,
  street           TEXT NOT NULL,
  city             TEXT NOT NULL,
  postcode         TEXT NOT NULL,
  country          TEXT NOT NULL,
  email            TEXT NOT NULL,
  items_hellers    INTEGER NOT NULL,
  shipping_hellers INTEGER NOT NULL,
  total_hellers    INTEGER NOT NULL,
  payment_id       TEXT NOT NULL,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS order_lines (
  id            INTEGER PRIMARY KEY,
  order_id      INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id    INTEGER NOT NULL,
  name          TEXT NOT NULL,
  grams         INTEGER NOT NULL DEFAULT 0,
  price_hellers INTEGER NOT NULL,
  quantity      INTEGER NOT NULL CHECK (quantity > 0)
);

CREATE TABLE IF NOT EXISTS outbox (
  id         INTEGER PRIMARY KEY,
  order_id   INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  attempts   INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS basket_items (
  session    TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  grams      INTEGER NOT NULL DEFAULT 0,
  quantity   INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (session, product_id, grams)
);
`;

/** Open the SQLite database and make sure the tables exist. Use ":memory:" in tests. */
export function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  // A basket made before sizes has no size in its lines. Baskets are short-lived: start them again.
  const basketCols = db.prepare("PRAGMA table_info(basket_items)").all() as { name: string }[];
  if (basketCols.length > 0 && !basketCols.some((c) => c.name === "grams")) db.exec("DROP TABLE basket_items");
  db.exec(SCHEMA);
  // A database made before orders could be shipped has no shipped_at yet.
  const cols = db.prepare("PRAGMA table_info(orders)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "shipped_at")) db.exec("ALTER TABLE orders ADD COLUMN shipped_at TEXT");
  // Order lines made before sizes have no size: 0 means "no size".
  const lineCols = db.prepare("PRAGMA table_info(order_lines)").all() as { name: string }[];
  if (!lineCols.some((c) => c.name === "grams")) db.exec("ALTER TABLE order_lines ADD COLUMN grams INTEGER NOT NULL DEFAULT 0");
  // Teas made before sizes existed move to the sizes table.
  moveTeasToSizes(db);
  return db;
}
