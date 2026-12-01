import { DatabaseSync } from 'node:sqlite';

// Schema changes, in order. Migration n (1-based) brings the schema to
// version n. Add new migrations at the end; never edit an old one, because
// the owners' data file already ran it.
export const MIGRATIONS: readonly string[] = [
  // 1: the products on the store page.
  // A CHECK passes when its result is NULL, so pack_grams needs IS NOT NULL.
  `CREATE TABLE products (
     id           INTEGER PRIMARY KEY,
     slug         TEXT    NOT NULL UNIQUE CHECK (slug <> '' AND slug NOT GLOB '*[^a-z0-9-]*'),
     kind         TEXT    NOT NULL CHECK (kind IN ('green', 'black', 'oolong', 'herbal', 'teaware')),
     name         TEXT    NOT NULL CHECK (name <> ''),
     description  TEXT    NOT NULL,
     price_halere INTEGER NOT NULL CHECK (price_halere > 0),
     pack_grams   INTEGER CHECK (
                    (kind =  'teaware' AND pack_grams IS NULL) OR
                    (kind <> 'teaware' AND pack_grams IS NOT NULL AND pack_grams > 0)),
     stock        INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
   ) STRICT`,
];

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

export function schemaVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  return row.user_version;
}

export function migrate(db: DatabaseSync): void {
  const current = schemaVersion(db);
  if (current > MIGRATIONS.length) {
    throw new Error(
      `The data file is from a newer version of the store (schema ${current}). ` +
        `This code knows schema ${MIGRATIONS.length}. Update the code, or restore an older backup.`,
    );
  }
  for (let version = current + 1; version <= MIGRATIONS.length; version++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[version - 1]!);
      db.exec(`PRAGMA user_version = ${version}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
