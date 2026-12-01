import type { DatabaseSync } from 'node:sqlite';
import { UserError } from '../errors.ts';

// The layout steps of the data file, in order. Step N brings the file to layout
// version N, kept in `PRAGMA user_version`. Never change a step that has shipped;
// add a new one at the end.
const STEPS: readonly string[] = [
  // 1 — the catalog: kinds, photos, products, store settings.
  `
  CREATE TABLE kinds (
    code     TEXT PRIMARY KEY,
    label    TEXT NOT NULL,
    position INTEGER NOT NULL UNIQUE
  );
  CREATE TABLE photos (
    id           INTEGER PRIMARY KEY,
    content_type TEXT NOT NULL,
    etag         TEXT NOT NULL,
    data         BLOB NOT NULL
  );
  CREATE TABLE products (
    id          INTEGER PRIMARY KEY,
    kind        TEXT NOT NULL REFERENCES kinds(code),
    name        TEXT NOT NULL,
    description TEXT NOT NULL,
    price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
    stock       INTEGER NOT NULL CHECK (stock >= 0),
    photo_id    INTEGER REFERENCES photos(id)
  );
  CREATE INDEX products_kind ON products(kind);
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  INSERT INTO kinds (code, label, position) VALUES
    ('green',   'Green tea',        1),
    ('black',   'Black tea',        2),
    ('oolong',  'Oolong tea',       3),
    ('herbal',  'Herbal tea',       4),
    ('teaware', 'Teapots and cups', 5);
  `,
];

export const LATEST_VERSION = STEPS.length;

export class NewerDataFileError extends UserError {
  constructor(found: number) {
    super(
      `The data file is from a newer version of the store (layout version ${found}; ` +
        `this store knows up to ${LATEST_VERSION}). Update the store, or use a backup ` +
        `made by this version. The data file was not changed.`,
    );
  }
}

export function layoutVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  return row.user_version;
}

/** Throws, and writes nothing, when the data file is newer than this store. */
export function assertNotNewer(db: DatabaseSync): void {
  const found = layoutVersion(db);
  if (found > LATEST_VERSION) throw new NewerDataFileError(found);
}

/** Runs every missing step, each in its own transaction. */
export function migrate(db: DatabaseSync): void {
  assertNotNewer(db);
  for (let version = layoutVersion(db); version < LATEST_VERSION; version++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(STEPS[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
