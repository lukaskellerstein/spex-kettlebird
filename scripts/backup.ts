/**
 * Writes a consistent copy of the whole store (products, photos, orders,
 * accounts) to one file. Safe to run while the store runs.
 *
 *   npm run backup                 → backups/kettlebird-YYYYMMDD-HHMM.db
 *   npm run backup -- /some/folder → /some/folder/kettlebird-YYYYMMDD-HHMM.db
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../src/config.ts';
import { backupTo } from '../src/db.ts';

const config = loadConfig();
if (!fs.existsSync(config.dbFile)) {
  console.error(`No data file at ${config.dbFile}. Start the store once first.`);
  process.exit(1);
}

const now = new Date();
const pad = (n: number) => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
const folder = path.resolve(process.argv[2] ?? 'backups');
const target = path.join(folder, `kettlebird-${stamp}.db`);
if (fs.existsSync(target)) {
  console.error(`${target} exists already. Wait a minute, or pick another folder.`);
  process.exit(1);
}

const db = new DatabaseSync(config.dbFile, { readOnly: true });
// If the running store is in the middle of a write, wait for it instead of failing.
db.exec('PRAGMA busy_timeout = 10000');
backupTo(db, target);
db.close();
console.log(`Backup written: ${target} (${Math.round(fs.statSync(target).size / 1024)} KB)`);
