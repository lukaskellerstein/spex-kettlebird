import { DatabaseSync } from "node:sqlite";
import { KINDS } from "./products.ts";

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

CREATE TABLE IF NOT EXISTS basket_items (
  session    TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  quantity   INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (session, product_id)
);
`;

/** Open the SQLite database and make sure the tables exist. Use ":memory:" in tests. */
export function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}
