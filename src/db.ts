import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createAccountsTable } from './accounts.ts';
import { addBasketSizes, createBasketTable } from './basket.ts';
import { addOrderSizes, addShippedAt, createOrderTables } from './orders.ts';
import { addPhotoVersion, createProductSizes, createProductsTable } from './products.ts';
import { createSessionsTable } from './sessions.ts';
import { createSignInLimitTables } from './sign-in-limit.ts';
import { addFreeShippingLimit, addLegalTexts, addMailAddress, createSettingsTable } from './settings.ts';
import { t } from './texts.ts';

/** One step of the data file's schema. Never change a step that has shipped: add a new one. */
export type Migration = (db: DatabaseSync) => void;

export const MIGRATIONS: Migration[] = [
  createProductsTable, // 1
  createBasketTable, // 2
  createSettingsTable, // 3
  createOrderTables, // 4
  addLegalTexts, // 5
  createAccountsTable, // 6
  createSessionsTable, // 7
  addPhotoVersion, // 8
  createSignInLimitTables, // 9
  addShippedAt, // 10
  addMailAddress, // 11
  addFreeShippingLimit, // 12
  createProductSizes, // 13
  addBasketSizes, // 14
  addOrderSizes, // 15
];

/**
 * Opens the data file, and makes it if it does not exist.
 * PRAGMA user_version counts the steps that already ran.
 */
export function openDb(file: string, migrations: Migration[] = MIGRATIONS): DatabaseSync {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');

  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
  if (version > migrations.length) {
    db.close();
    throw new Error(t.dataFileTooNew(file, version, migrations.length));
  }
  for (let step = version; step < migrations.length; step++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      migrations[step]!(db);
      db.exec(`PRAGMA user_version = ${step + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      db.close();
      throw err;
    }
  }
  return db;
}
