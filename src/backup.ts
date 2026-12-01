import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { backup, type DatabaseSync } from 'node:sqlite';

/** The temp folder of a backup starts with this. It sits beside the data file. */
export const BACKUP_TEMP_PREFIX = '.kettlebird-backup-';

const pragueParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** The file name of a backup, with the date and time in Prague: "kettlebird-2026-12-01-1405.sqlite". */
export function backupName(now = new Date()): string {
  const p = Object.fromEntries(pragueParts.formatToParts(now).map(({ type, value }) => [type, value]));
  return `kettlebird-${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}.sqlite`;
}

/**
 * Sends a full copy of the data file as a download (spec 004, A5 and D2). SQLite's own
 * backup makes the copy page by page while the store runs, so the copy is whole even if an
 * order comes in meanwhile. The copy goes to a temp folder beside the data file (the store
 * can always write there), and the folder is gone before the download starts.
 */
export async function sendBackup(db: DatabaseSync, res: ServerResponse): Promise<void> {
  const file = db.location();
  const dir = await mkdtemp(join(file ? dirname(file) : tmpdir(), BACKUP_TEMP_PREFIX));
  let bytes: Buffer;
  try {
    const copy = join(dir, 'backup.sqlite');
    await backup(db, copy);
    bytes = await readFile(copy);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  res.writeHead(200, {
    'Content-Type': 'application/vnd.sqlite3',
    'Content-Length': bytes.byteLength,
    'Content-Disposition': `attachment; filename="${backupName()}"`,
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(bytes);
}
