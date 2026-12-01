import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { databasePath, paths } from './config.ts';

/** Local date and time for a file name, for example 2026-12-01_13-45-10. */
function localStamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}_` +
    `${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`
  );
}

/**
 * Copies the data file into `targetDir` with the SQLite backup API. This is
 * safe while the store runs, unlike a plain file copy.
 */
export async function backupDatabase(source: string, targetDir: string, now = new Date()): Promise<string> {
  if (!fs.existsSync(source)) throw new Error(`There is no data file at ${source}. Start the store once first.`);
  fs.mkdirSync(targetDir, { recursive: true });
  const target = path.join(targetDir, `kettlebird-${localStamp(now)}.db`);
  if (fs.existsSync(target)) throw new Error(`${target} is already there.`);

  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(db, target);
  } finally {
    db.close();
  }
  return target;
}

if (import.meta.main) {
  const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : paths.backups;
  try {
    const target = await backupDatabase(databasePath(), targetDir);
    console.log(`Backup saved: ${target}`);
  } catch (error) {
    console.error(`Backup failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
