import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backupName, backupStore } from '../../src/backup.ts';
import { openStore } from '../../src/store.ts';

const now = new Date(2026, 11, 1, 9, 5);

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'kettlebird-'));
}

function countProducts(dbFile: string): number {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    return (db.prepare('SELECT count(*) AS n FROM products').get() as { n: number }).n;
  } finally {
    db.close();
  }
}

test('backupName uses local date and time', () => {
  assert.equal(backupName(now), 'kettlebird-2026-12-01-0905');
});

test('backup copies the database and the photos', async () => {
  const dataDir = tempDir();
  openStore({ dataDir, seedDir: 'seed' }).close();

  const folder = await backupStore(dataDir, now);

  assert.equal(folder, join(dataDir, 'backups', 'kettlebird-2026-12-01-0905'));
  assert.equal(countProducts(join(folder, 'kettlebird.db')), 13);
  assert.equal(readdirSync(join(folder, 'photos')).length, 13);
});

test('backup works while the store is open', async () => {
  const dataDir = tempDir();
  const store = openStore({ dataDir, seedDir: 'seed' });
  try {
    const folder = await backupStore(dataDir, now);
    assert.equal(countProducts(join(folder, 'kettlebird.db')), 13);
    assert.equal(readdirSync(join(folder, 'photos')).length, 13);
  } finally {
    store.close();
  }
});

test('two backups in the same minute', async () => {
  const dataDir = tempDir();
  openStore({ dataDir, seedDir: 'seed' }).close();

  const first = await backupStore(dataDir, now);
  const second = await backupStore(dataDir, now);

  assert.equal(basename(first), 'kettlebird-2026-12-01-0905');
  assert.equal(basename(second), 'kettlebird-2026-12-01-0905-2');
  assert.ok(existsSync(join(first, 'kettlebird.db')));
  assert.ok(existsSync(join(second, 'kettlebird.db')));
});

test('nothing to back up', async () => {
  const dataDir = tempDir();
  await assert.rejects(backupStore(dataDir, now), /Nothing to back up/);
  assert.equal(existsSync(join(dataDir, 'backups')), false);
});
