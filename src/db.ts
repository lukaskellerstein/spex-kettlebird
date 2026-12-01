import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;

/** Opens the database file. Makes the folder for it if it is not there yet. */
export function openDatabase(path: string): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}

type Migration = { version: number; name: string; sql: string };

/** Reads migrations/NNNN-name.sql, in order. The numbers must be 1, 2, 3 and so on. */
export function loadMigrations(dir: string): Migration[] {
  const migrations = readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .map((file) => {
      const match = /^(\d+)-[\w-]+\.sql$/.exec(file);
      if (!match) throw new Error(`Migration file name must look like 0001-name.sql: ${file}`);
      return { version: Number(match[1]), name: file, sql: readFileSync(join(dir, file), 'utf8') };
    })
    .sort((a, b) => a.version - b.version);

  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new Error(`Migration ${migration.name} must have number ${index + 1}.`);
    }
  });
  return migrations;
}

/**
 * Brings the database up to the newest schema. Each migration runs once, in a
 * transaction. SQLite's user_version holds the number of the last one that ran.
 */
export function migrate(db: Database, dir: string): { from: number; to: number } {
  const from = userVersion(db);
  const migrations = loadMigrations(dir);
  const newest = migrations.length;
  if (from > newest) {
    throw new Error(
      `The database is at schema ${from}, but this code knows only up to ${newest}. Use newer code.`,
    );
  }

  for (const migration of migrations.slice(from)) {
    transaction(db, () => {
      db.exec(migration.sql);
      db.exec(`PRAGMA user_version = ${migration.version}`);
    });
  }
  return { from, to: userVersion(db) };
}

export function transaction<T>(db: Database, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function userVersion(db: Database): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  return row.user_version;
}
