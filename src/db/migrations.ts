// Schema versions and the first start (research R6, data-model.md).
// user_version 0: a new file. One transaction creates the tables, loads the
// samples, and sets user_version = 1. So a first start either ends with a full
// store or leaves nothing.
import { StartError } from '../messages.ts';
import { checkSamples } from '../samples/check-samples.ts';
import { readSamples } from '../samples/read-samples.ts';
import { type DatabaseSync, transaction, userVersion } from './database.ts';

/** The schema version that this code knows. */
export const SCHEMA_VERSION = 1;

const SCHEMA_1 = `
CREATE TABLE product (
  id INTEGER PRIMARY KEY,
  group_code TEXT NOT NULL,
  name TEXT NOT NULL,
  short_text TEXT NOT NULL,
  price_czk INTEGER NOT NULL,
  stock INTEGER NOT NULL,
  CHECK (group_code IN ('green','black','oolong','herbal','teaware')),
  CHECK (length(trim(name)) > 0),
  CHECK (length(trim(short_text)) > 0),
  CHECK (price_czk > 0),
  CHECK (stock >= 0)
) STRICT;

CREATE TABLE product_photo (
  product_id INTEGER PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE,
  mime_type TEXT NOT NULL,
  bytes BLOB NOT NULL,
  CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  CHECK (length(bytes) BETWEEN 1 AND 2097152)
) STRICT;
`;

export type MigrateResult = {
  /** The number of sample products loaded now, or null when the store already had data. */
  loadedSamples: number | null;
};

export function migrate(db: DatabaseSync, options: { samplesDir: string }): MigrateResult {
  const version = userVersion(db);
  if (version === SCHEMA_VERSION) return { loadedSamples: null };
  if (version > SCHEMA_VERSION) throw new StartError('newer-data');
  if (version < 0) {
    throw new StartError('db-unreadable', {
      cause: new Error(`The data file has an unknown version: ${version}.`),
    });
  }

  // Check every sample before any write (FR-023).
  const { entries, readPhoto } = readSamples(options.samplesDir);
  const { products, errors } = checkSamples(entries, readPhoto);
  if (errors.length > 0) throw new StartError('sample-errors', { lines: errors });

  transaction(db, () => {
    db.exec(SCHEMA_1);
    const insertProduct = db.prepare(
      'INSERT INTO product (group_code, name, short_text, price_czk, stock) VALUES (?, ?, ?, ?, ?)',
    );
    const insertPhoto = db.prepare(
      'INSERT INTO product_photo (product_id, mime_type, bytes) VALUES (?, ?, ?)',
    );
    for (const product of products) {
      const { lastInsertRowid } = insertProduct.run(
        product.groupCode,
        product.name,
        product.shortText,
        product.priceCzk,
        product.stock,
      );
      if (product.photo) {
        insertPhoto.run(lastInsertRowid, product.photo.mimeType, product.photo.bytes);
      }
    }
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });

  return { loadedSamples: products.length };
}
