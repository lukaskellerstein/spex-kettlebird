import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { knownKinds, loadSeed, readSeed } from '../seed.ts';
import { assertNotNewer, migrate } from './migrations.ts';

export type Database = DatabaseSync;

/** Opens a connection and sets the pragmas every connection needs. */
export function connect(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec('PRAGMA foreign_keys = ON');
    // Check the layout version before anything that can write to the file.
    assertNotNewer(db);
    // DELETE, not WAL: a stopped store leaves exactly one file.
    db.exec('PRAGMA journal_mode = DELETE');
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}

/** Opens a data file that exists, and brings it up to the current layout. */
export function openDatabase(dbPath: string): DatabaseSync {
  if (!fs.existsSync(dbPath)) {
    throw new Error(`No data file at ${dbPath}.`);
  }
  const db = connect(dbPath);
  try {
    migrate(db);
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}

function removeIfThere(file: string): void {
  fs.rmSync(file, { force: true });
}

/**
 * The first start: builds a new data file from the seed. The file is built at
 * `<dbPath>.creating` and renamed only when it is complete, so a failed first
 * start leaves no data file behind.
 */
export function createDataFile(dbPath: string, seedDir: string): void {
  const temp = `${dbPath}.creating`;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  removeIfThere(temp);
  removeIfThere(`${temp}-journal`);
  let db: DatabaseSync | undefined;
  try {
    db = connect(temp);
    migrate(db);
    const seed = readSeed(seedDir, knownKinds(db));
    loadSeed(db, seed);
    db.close();
    db = undefined;
    fs.renameSync(temp, dbPath);
  } catch (err) {
    db?.close();
    removeIfThere(temp);
    removeIfThere(`${temp}-journal`);
    throw err;
  }
}

/** Opens the data file, and builds it from the seed first when it does not exist. */
export function openOrCreate(dbPath: string, seedDir: string): { db: DatabaseSync; created: boolean } {
  const created = !fs.existsSync(dbPath);
  if (created) createDataFile(dbPath, seedDir);
  return { db: openDatabase(dbPath), created };
}
