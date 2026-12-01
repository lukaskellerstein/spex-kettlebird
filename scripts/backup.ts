import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { backup } from 'node:sqlite';
import { loadConfig, PATHS } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';

// Makes a copy of the store database in backups/. It is safe while the store runs.
// Usage: npm run backup

const { databasePath } = loadConfig();
if (databasePath === ':memory:' || !existsSync(databasePath)) {
  console.error(`There is no database to back up at ${databasePath}. Start the store once first.`);
  process.exit(1);
}

const target = join(PATHS.backups, `kettlebird-${localStamp(new Date())}.db`);
mkdirSync(PATHS.backups, { recursive: true });

const db = openDatabase(databasePath);
try {
  await backup(db, target);
} finally {
  db.close();
}
console.log(`Backup saved: ${target}`);
console.log('Copy this file to a safe place, for example a USB stick or a cloud folder.');

/** The local date and time as 2026-12-01_13-32-54, so the file names sort by time. */
function localStamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `${day}_${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;
}
