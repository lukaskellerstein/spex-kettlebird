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

/** The id of a seed product, by its slug. */
export function productId(db: Database, slug: string): number {
  const row = db.prepare('SELECT id FROM products WHERE slug = ?').get(slug) as
    | { id: number }
    | undefined;
  if (!row) throw new Error(`No product "${slug}" in the test database.`);
  return row.id;
}

/** Sets the stock of a product, as the back office will. */
export function setStock(db: Database, slug: string, stock: number): void {
  db.prepare('UPDATE products SET stock = ? WHERE slug = ?').run(stock, slug);
}

/** The stock of a product now. */
export function stockOf(db: Database, slug: string): number {
  const row = db.prepare('SELECT stock FROM products WHERE slug = ?').get(slug) as { stock: number };
  return row.stock;
}
