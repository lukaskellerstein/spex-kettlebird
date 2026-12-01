// One-file backups of the data file (AD-22): SQLite's online backup into a
// temporary name, checked, made readable by the owner only, then renamed.

import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { backup as sqliteBackup, DatabaseSync } from 'node:sqlite';
import type { Db } from '../db/index.ts';
import type { Clock } from '../lib/clock.ts';
import type { Log } from '../lib/log.ts';
import { errorCodeFields } from '../lib/log.ts';

export type BackupOptions = {
  dir: string;
  clock: Clock;
  log: Log;
};

// kettlebird-<UTC yyyymmddThhmmss>.sqlite
export function backupFileName(date: Date): string {
  const stamp = date.toISOString().slice(0, 19).replace(/[-:]/g, '');
  return `kettlebird-${stamp}.sqlite`;
}

function codedError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

function removeWithCompanions(file: string): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${file}${suffix}`, { force: true });
}

// Writes a consistent copy of `db` into `dir` and returns its file name. The
// copy is in rollback-journal mode, so it is one file with no -wal beside it.
// On any failure the temporary file is removed, `backup.failed` logs codes only
// (never the path), and a plain `backup failed` error is thrown.
export async function backup(db: Db, { dir, clock, log }: BackupOptions): Promise<string> {
  const name = backupFileName(clock.now());
  const target = path.join(dir, name);
  const partial = `${target}.partial`;
  let wrote = false;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (existsSync(target)) throw codedError('backup file exists', 'EEXIST');
    removeWithCompanions(partial);
    wrote = true;
    await sqliteBackup(db, partial);
    const copy = new DatabaseSync(partial);
    try {
      copy.exec('PRAGMA journal_mode = DELETE');
      const result = copy.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
      if (result.length !== 1 || result[0]?.integrity_check !== 'ok') {
        throw codedError('backup copy failed its integrity check', 'EINTEGRITY');
      }
    } finally {
      copy.close();
    }
    chmodSync(partial, 0o600);
    if (existsSync(target)) throw codedError('backup file exists', 'EEXIST');
    renameSync(partial, target);
  } catch (error) {
    if (wrote) {
      try {
        removeWithCompanions(partial);
      } catch {
        // The failure below is what matters; a leftover .partial is never read.
      }
    }
    const fields = errorCodeFields(error);
    log.error('backup.failed', fields);
    throw Object.assign(new Error('backup failed'), fields);
  }
  log.info('backup.written', { file: name });
  return name;
}
