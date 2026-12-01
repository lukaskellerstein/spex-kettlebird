// The one SQLite data file of the store: opened, on the first start created and seeded (D3).

import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SEED } from "./catalog.ts";
import type { Group, Product } from "./catalog.ts";

export interface DataFile {
  db: DatabaseSync;
  listProducts(): Product[];
  close(): void;
}

// The folder of package.json (D2): a relative path is resolved from it.
const STORE_DIR = resolve(import.meta.dirname, "..");

const CREATE_PRODUCTS = `CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  group_name TEXT NOT NULL CHECK (group_name IN ('Green', 'Black', 'Oolong', 'Herbal', 'Teapots and cups')),
  short_text TEXT NOT NULL,
  price_czk INTEGER NOT NULL CHECK (price_czk >= 0),
  stock INTEGER NOT NULL CHECK (stock >= 0),
  photo TEXT NOT NULL
)`;

interface ProductRow {
  id: number;
  name: string;
  group_name: string;
  short_text: string;
  price_czk: number;
  stock: number;
  photo: string;
}

function createAndSeed(db: DatabaseSync): void {
  db.exec("BEGIN");
  try {
    db.exec(CREATE_PRODUCTS);
    db.exec("PRAGMA user_version = 1");
    const insert = db.prepare(
      "INSERT INTO products (name, group_name, short_text, price_czk, stock, photo) VALUES (?, ?, ?, ?, ?, ?)",
    );
    for (const p of SEED) {
      insert.run(p.name, p.group, p.text, p.priceCzk, p.stock, p.photo);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function openDataFile(path: string): DataFile {
  const file = resolve(STORE_DIR, path);
  const isNew = !existsSync(file);
  if (isNew) {
    mkdirSync(dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  if (isNew) {
    try {
      createAndSeed(db);
    } catch (error) {
      db.close();
      throw error;
    }
  }
  return {
    db,
    listProducts(): Product[] {
      const rows = db
        .prepare("SELECT id, name, group_name, short_text, price_czk, stock, photo FROM products ORDER BY id")
        .all() as unknown as ProductRow[];
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        group: row.group_name as Group,
        text: row.short_text,
        priceCzk: row.price_czk,
        stock: row.stock,
        photo: row.photo,
      }));
    },
    close(): void {
      db.close();
    },
  };
}
