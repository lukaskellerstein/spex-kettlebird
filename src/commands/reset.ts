// `npm run reset`: first a backup, then all store data becomes the sample data
// from the seed again, in one transaction. Safe while the store runs.

import fs from 'node:fs';
import { displayPath, loadConfig, type Config } from '../config.ts';
import { createDataFile, openDatabase } from '../db/open.ts';
import { knownKinds, readSeed, replaceWithSeed } from '../seed.ts';
import { makeBackup } from './backup.ts';

/** Returns the path of the backup, or null when there was no data file to back up. */
export function resetToSeed(config: Config): string | null {
  if (!fs.existsSync(config.dbPath)) {
    createDataFile(config.dbPath, config.seedDir);
    return null;
  }
  const backup = makeBackup(config.dbPath, config.backupDir);
  const db = openDatabase(config.dbPath);
  try {
    const seed = readSeed(config.seedDir, knownKinds(db));
    replaceWithSeed(db, seed);
  } finally {
    db.close();
  }
  return backup;
}

export async function main(): Promise<void> {
  const config = loadConfig();
  const backup = resetToSeed(config);
  if (backup) {
    console.log(`Backup made: ${displayPath(backup)}`);
    console.log('The store data is the sample data from the seed again.');
  } else {
    console.log(`There was no data file yet. Made a new one at ${displayPath(config.dbPath)} with the sample products.`);
  }
}
