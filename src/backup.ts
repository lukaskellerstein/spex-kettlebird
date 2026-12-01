import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { DB_FILE_NAME } from './store.ts';

const pad = (n: number): string => String(n).padStart(2, '0');

// kettlebird-YYYY-MM-DD-HHMM, in local time, so it matches the owners' clock.
export function backupName(now: Date): string {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `kettlebird-${date}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

// Makes a new folder that never overwrites an older backup: the first free
// name of <name>, <name>-2, <name>-3, ...
function makeNewFolder(parent: string, name: string): string {
  mkdirSync(parent, { recursive: true });
  for (let n = 1; ; n++) {
    const folder = join(parent, n === 1 ? name : `${name}-${n}`);
    try {
      mkdirSync(folder);
      return folder;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
}

// Copies the database and the photos into data/backups/<name>/. The
// database copy uses SQLite's backup, so it is safe while the store runs.
export async function backupStore(dataDir: string, now: Date): Promise<string> {
  const dbPath = join(dataDir, DB_FILE_NAME);
  if (!existsSync(dbPath)) {
    throw new Error(`Nothing to back up: ${dbPath} does not exist. Start the store once with npm start.`);
  }

  const folder = resolve(makeNewFolder(join(dataDir, 'backups'), backupName(now)));
  const source = new DatabaseSync(dbPath, { readOnly: true });
  try {
    await backup(source, join(folder, DB_FILE_NAME));
  } finally {
    source.close();
  }

  const photosDir = join(dataDir, 'photos');
  if (existsSync(photosDir)) {
    cpSync(photosDir, join(folder, 'photos'), { recursive: true });
  }
  return folder;
}
