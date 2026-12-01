import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';
import { backupDatabase } from '../src/backup.ts';
import { openDatabase, prepareDatabase } from '../src/db.ts';
import { insertProducts } from '../src/seed.ts';
import { item } from './helpers.ts';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kettlebird-backup-'));

describe('backupDatabase', () => {
  test('writes a full copy, while the store has the file open', async () => {
    const dir = tempDir();
    const source = path.join(dir, 'kettlebird.db');
    const live = openDatabase(source);
    prepareDatabase(live, (db) => insertProducts(db, [item({ name: 'A' }), item({ name: 'B' })]));

    const localTime = new Date(2026, 11, 1, 9, 30, 5);
    const target = await backupDatabase(source, path.join(dir, 'backups'), localTime);
    live.close();

    assert.equal(target, path.join(dir, 'backups', 'kettlebird-2026-12-01_09-30-05.db'));
    const copy = new DatabaseSync(target, { readOnly: true });
    assert.deepEqual(
      copy.prepare('SELECT name FROM products ORDER BY name').all().map((row) => ({ ...row })),
      [{ name: 'A' }, { name: 'B' }],
    );
    copy.close();
  });

  test('says so when there is no data file yet, and creates none', async () => {
    const dir = tempDir();
    const source = path.join(dir, 'missing.db');
    await assert.rejects(backupDatabase(source, dir), /Start the store once first/);
    assert.equal(fs.existsSync(source), false);
  });
});
