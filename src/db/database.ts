// Opens the one data file of the store (research R3, R5).
// All SQL of the store lives in src/db/, so a change in node:sqlite touches one folder.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { StartError } from '../messages.ts';

export type { DatabaseSync };

/**
 * Opens the data file, and makes its folder if it is missing.
 * Throws StartError `db-not-writable` or `db-unreadable`.
 */
export function openDatabase(dbPath: string): DatabaseSync {
  const dir = path.dirname(dbPath);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(fs.existsSync(dbPath) ? dbPath : dir, fs.constants.W_OK);
  } catch (error) {
    throw new StartError('db-not-writable', { cause: error });
  }

  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA foreign_keys = ON');
    // DELETE, not WAL: when the store is stopped, the .db file alone is complete.
    db.exec('PRAGMA journal_mode = DELETE');
    db.exec('PRAGMA synchronous = FULL');
    userVersion(db);
    return db;
  } catch (error) {
    if (db?.isOpen) db.close();
    throw new StartError('db-unreadable', { cause: error });
  }
}

/** The schema version of the data file (data-model.md → Database settings and version). */
export function userVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get();
  return Number(row?.user_version ?? 0);
}

/** Runs fn in one transaction. On an error, it rolls back and throws again. */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
