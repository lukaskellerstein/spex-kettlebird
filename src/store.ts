import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { insertProducts } from './catalog.ts';
import { migrate, openDatabase } from './db.ts';
import { copySeedPhotos, readSeed } from './seed.ts';

export const DB_FILE_NAME = 'kettlebird.db';

export interface Store {
  db: DatabaseSync;
  dataDir: string;
  photosDir: string;
  close(): void;
}

// Opens the owners' data folder. A new data file gets the sample items and
// their drawings. An existing one is only migrated.
export function openStore(paths: { dataDir: string; seedDir: string }): Store {
  const { dataDir, seedDir } = paths;
  const dbPath = join(dataDir, DB_FILE_NAME);
  const photosDir = join(dataDir, 'photos');

  mkdirSync(dataDir, { recursive: true });
  const isNew = !existsSync(dbPath);
  const db = openDatabase(dbPath);

  try {
    migrate(db);
  } catch (err) {
    db.close();
    throw err;
  }

  if (isNew) {
    const seedFile = join(seedDir, 'products.json');
    try {
      insertProducts(db, readSeed(seedFile));
      copySeedPhotos(join(seedDir, 'photos'), photosDir);
    } catch (err) {
      // Leave no half-made data file, so the next start seeds again.
      db.close();
      rmSync(dbPath, { force: true });
      rmSync(`${dbPath}-journal`, { force: true });
      throw new Error(`Could not load the sample data from ${seedFile}: ${(err as Error).message}`);
    }
  }

  mkdirSync(photosDir, { recursive: true });
  return { db, dataDir, photosDir, close: () => db.close() };
}
