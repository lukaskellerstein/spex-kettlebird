// Backups. VACUUM INTO writes a clean, complete copy of the database while
// the store keeps running. A backup is one file: copy it anywhere.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Db } from './db.ts';

export function backupTo(db: Db, file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  db.run('VACUUM INTO ?', tmp);
  fs.renameSync(tmp, file);
}

/** A copy of the whole store, as bytes, for the download button. */
export function backupBytes(db: Db): Buffer {
  const file = path.join(os.tmpdir(), `kettlebird-download-${crypto.randomBytes(6).toString('hex')}.sqlite`);
  try {
    db.run('VACUUM INTO ?', file);
    return fs.readFileSync(file);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

export function backupName(date = new Date()): string {
  return `kettlebird-${date.toISOString().slice(0, 10)}.sqlite`;
}

/** Makes today's backup if it is not there yet, and deletes the oldest ones. */
export function dailyBackup(db: Db, dir: string, keep: number, date = new Date()): string | null {
  const file = path.join(dir, backupName(date));
  let made: string | null = null;
  if (!fs.existsSync(file)) {
    backupTo(db, file);
    made = file;
  }
  const old = fs
    .readdirSync(dir)
    .filter((f) => /^kettlebird-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f))
    .sort()
    .reverse()
    .slice(keep);
  for (const f of old) fs.rmSync(path.join(dir, f));
  return made;
}
