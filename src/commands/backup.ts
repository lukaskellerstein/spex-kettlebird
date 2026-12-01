// `npm run backup`: a complete, consistent copy of the data file in backups/,
// named with the date and time. Safe while the store runs. Never overwrites.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { displayPath, loadConfig } from '../config.ts';
import { UserError } from '../errors.ts';

const two = (n: number) => String(n).padStart(2, '0');

/** kettlebird-YYYY-MM-DD-HHMMSS.db, in local time. */
export function backupBaseName(now: Date): string {
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  return `kettlebird-${date}-${time}`;
}

/** Writes a new backup and returns its path. */
export function makeBackup(dbPath: string, backupDir: string, now = new Date()): string {
  if (!fs.existsSync(dbPath)) {
    throw new UserError(
      `There is no data file at ${displayPath(dbPath)} yet, so there is nothing to back up.\n` +
        'Start the store once with: npm start',
    );
  }
  fs.mkdirSync(backupDir, { recursive: true });

  const base = backupBaseName(now);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    for (let n = 1; ; n++) {
      const target = path.join(backupDir, n === 1 ? `${base}.db` : `${base}-${n}.db`);
      if (fs.existsSync(target)) continue;
      try {
        // A consistent snapshot, also while the store writes. SQLite refuses to
        // write over a file that exists, so a backup never replaces another.
        db.prepare('VACUUM INTO ?').run(target);
        return target;
      } catch (err) {
        if (fs.existsSync(target)) continue; // made by someone else a moment ago
        throw err;
      }
    }
  } finally {
    db.close();
  }
}

export async function main(): Promise<void> {
  const config = loadConfig();
  const file = makeBackup(config.dbPath, config.backupDir);
  console.log(`Backup made: ${displayPath(file)}`);
}
