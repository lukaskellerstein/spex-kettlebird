import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PATHS } from '../../src/config.ts';
import { migrate, openDatabase, type Database } from '../../src/db.ts';
import { seedCatalog } from '../../src/seed.ts';

/** A new in-memory database with the newest schema, and the sample products if asked. */
export function testDatabase({ seed = true } = {}): Database {
  const db = openDatabase(':memory:');
  migrate(db, PATHS.migrations);
  if (seed) seedCatalog(db, PATHS.seed);
  return db;
}

/** A new temp folder with the given files in it. */
export function tempDir(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'kettlebird-test-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}
