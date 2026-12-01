// The seed: `catalog.json` and `photos/` in the seed folder. The store loads it
// into an empty data file on the first start, and again on `npm run reset`.
// `readSeed` checks everything before anything is written.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { UserError } from './errors.ts';
import { parsePrice } from './money.ts';

export type SeedPhoto = { file: string; contentType: string; etag: string; data: Uint8Array };

export type SeedProduct = {
  kind: string;
  name: string;
  text: string;
  priceMinor: number;
  stock: number;
  photo: SeedPhoto | null;
};

export type Seed = {
  store: { currency: string; locale: string };
  products: SeedProduct[];
};

export class SeedError extends UserError {}

const PHOTO_TYPES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const PRODUCT_FIELDS = new Set(['kind', 'name', 'text', 'price', 'stock', 'photo']);

type Json = unknown;

function isObject(value: Json): value is Record<string, Json> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readCatalogJson(seedDir: string): Json {
  const file = path.join(seedDir, 'catalog.json');
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new SeedError(`Seed file error: cannot read ${file}.`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new SeedError(`Seed file error: ${file} is not valid JSON (${(err as Error).message}).`);
  }
}

function readStore(raw: Json): Seed['store'] {
  const fail = (field: string, problem: string) =>
    new SeedError(`Seed file error in "store", field "${field}": ${problem}`);
  if (!isObject(raw)) throw fail('store', 'must be an object with "currency" and "locale".');
  const { currency, locale } = raw;
  if (typeof currency !== 'string' || !Intl.supportedValuesOf('currency').includes(currency)) {
    throw fail('currency', `"${String(currency)}" is not a known ISO 4217 currency code, such as "CZK".`);
  }
  if (typeof locale !== 'string' || Intl.NumberFormat.supportedLocalesOf([locale]).length === 0) {
    throw fail('locale', `"${String(locale)}" is not a known locale, such as "cs-CZ".`);
  }
  return { currency, locale };
}

function readPhoto(seedDir: string, file: string, fail: (problem: string) => SeedError): SeedPhoto {
  if (file !== path.basename(file) || file.startsWith('.')) {
    throw fail(`"${file}" must be a plain file name in the photos folder.`);
  }
  const contentType = PHOTO_TYPES[path.extname(file).toLowerCase()];
  if (!contentType) {
    throw fail(`"${file}" must end with ${Object.keys(PHOTO_TYPES).join(', ')}.`);
  }
  let data: Buffer;
  try {
    data = fs.readFileSync(path.join(seedDir, 'photos', file));
  } catch {
    throw fail(`the photo file "${file}" does not exist in ${path.join(seedDir, 'photos')}.`);
  }
  const etag = crypto.createHash('sha256').update(data).digest('hex');
  return { file, contentType, etag, data: new Uint8Array(data) };
}

function readProduct(seedDir: string, raw: Json, index: number, kinds: readonly string[]): SeedProduct {
  const name = isObject(raw) && typeof raw.name === 'string' && raw.name.trim() ? raw.name : null;
  const who = name ? `product "${name}"` : `product number ${index + 1}`;
  const failField = (field: string) => (problem: string) =>
    new SeedError(`Seed file error in ${who}, field "${field}": ${problem}`);

  if (!isObject(raw)) throw failField('product')('must be an object.');
  for (const key of Object.keys(raw)) {
    if (!PRODUCT_FIELDS.has(key)) {
      throw failField(key)(`is not a known field. Known fields: ${[...PRODUCT_FIELDS].join(', ')}.`);
    }
  }
  if (typeof raw.kind !== 'string' || !kinds.includes(raw.kind)) {
    throw failField('kind')(`"${String(raw.kind)}" is not a known kind (${kinds.join(', ')}).`);
  }
  if (!name) throw failField('name')('must be a text that is not empty.');
  if (typeof raw.text !== 'string' || !raw.text.trim()) {
    throw failField('text')('must be a text that is not empty.');
  }
  if (typeof raw.price !== 'string') {
    throw failField('price')('must be a text of whole crowns, such as "189".');
  }
  let priceMinor: number;
  try {
    priceMinor = parsePrice(raw.price);
  } catch (err) {
    throw failField('price')(`${(err as Error).message}.`);
  }
  if (typeof raw.stock !== 'number' || !Number.isSafeInteger(raw.stock) || raw.stock < 0) {
    throw failField('stock')(`${JSON.stringify(raw.stock)} must be a whole number, 0 or more.`);
  }
  let photo: SeedPhoto | null = null;
  if (raw.photo !== undefined && raw.photo !== null) {
    if (typeof raw.photo !== 'string') throw failField('photo')('must be a file name, such as "sencha.svg".');
    photo = readPhoto(seedDir, raw.photo, failField('photo'));
  }
  return { kind: raw.kind, name, text: raw.text, priceMinor, stock: raw.stock, photo };
}

/** Reads and checks the seed. Every error names the product and the field. */
export function readSeed(seedDir: string, kinds: readonly string[]): Seed {
  const raw = readCatalogJson(seedDir);
  if (!isObject(raw)) throw new SeedError('Seed file error: catalog.json must hold an object.');
  const store = readStore(raw.store);
  if (!Array.isArray(raw.products)) {
    throw new SeedError('Seed file error: field "products" must be a list.');
  }
  const products = raw.products.map((p: Json, i: number) => readProduct(seedDir, p, i, kinds));
  return { store, products };
}

/** The kind codes that the data file knows. */
export function knownKinds(db: DatabaseSync): string[] {
  return db.prepare('SELECT code FROM kinds ORDER BY position').all().map((r) => String(r.code));
}

function insertSeed(db: DatabaseSync, seed: Seed): void {
  const setSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  setSetting.run('currency', seed.store.currency);
  setSetting.run('locale', seed.store.locale);

  const insertPhoto = db.prepare('INSERT INTO photos (content_type, etag, data) VALUES (?, ?, ?)');
  const insertProduct = db.prepare(
    'INSERT INTO products (kind, name, description, price_minor, stock, photo_id) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (const p of seed.products) {
    let photoId: number | bigint | null = null;
    if (p.photo) {
      photoId = insertPhoto.run(p.photo.contentType, p.photo.etag, p.photo.data).lastInsertRowid;
    }
    insertProduct.run(p.kind, p.name, p.text, p.priceMinor, p.stock, photoId);
  }
}

function inTransaction(db: DatabaseSync, work: () => void): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    work();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Loads a checked seed into a data file with no store data yet, in one transaction. */
export function loadSeed(db: DatabaseSync, seed: Seed): void {
  inTransaction(db, () => insertSeed(db, seed));
}

/** Replaces all store data with a checked seed, in one transaction. */
export function replaceWithSeed(db: DatabaseSync, seed: Seed): void {
  inTransaction(db, () => {
    db.exec('DELETE FROM products; DELETE FROM photos; DELETE FROM settings;');
    insertSeed(db, seed);
  });
}
