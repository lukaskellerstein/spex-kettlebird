import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Clock } from '../lib/clock.ts';
import type { Log } from '../lib/log.ts';
import type { Db } from './open.ts';
import { tx } from './tx.ts';

export type MigrateOptions = {
  clock: Clock;
  log: Log;
  dir?: string;
};

// AD-5: src/db/migrations/NNNN-<module>-<slug>.sql
const migrationName = /^\d{4}-[a-z0-9]+-[a-z0-9-]+\.sql$/;

export const defaultMigrationsDir = path.join(import.meta.dirname, 'migrations');

// Reads and checks every migration file name; throws before anything is applied.
function listMigrations(dir: string): string[] {
  // Any case of .sql is a candidate, so the naming check refuses `.SQL`.
  const names = readdirSync(dir)
    .filter((name) => /\.sql$/i.test(name))
    .sort();
  const seenNumbers = new Set<string>();
  for (const name of names) {
    if (!migrationName.test(name)) {
      throw new Error(`migration file name does not match NNNN-<module>-<slug>.sql: ${name}`);
    }
    const number = name.slice(0, 4);
    if (seenNumbers.has(number)) {
      throw new Error(`two migration files share the number ${number}`);
    }
    seenNumbers.add(number);
  }
  return names;
}

// Applies pending migrations in name order, each in its own transaction together
// with its schema_migrations row. Returns the names it applied.
export function migrate(db: Db, { clock, log, dir = defaultMigrationsDir }: MigrateOptions): string[] {
  const names = listMigrations(dir);

  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL) STRICT',
  );
  const rows = db.prepare('SELECT name FROM schema_migrations').all() as { name: string }[];
  const done = new Set(rows.map((row) => row.name));
  const isRecorded = db.prepare('SELECT 1 FROM schema_migrations WHERE name = ?');
  const record = db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)');

  const applied: string[] = [];
  for (const name of names) {
    if (done.has(name)) continue;
    const sql = readFileSync(path.join(dir, name), 'utf8');
    // Checked again under the write lock: another process opening the same
    // file may have applied it since `done` was read.
    const ran = tx(db, () => {
      if (isRecorded.get(name) !== undefined) return false;
      db.exec(sql);
      record.run(name, clock.now().toISOString());
      return true;
    });
    if (!ran) continue;
    log.info('migration.applied', { name });
    applied.push(name);
  }
  return applied;
}
