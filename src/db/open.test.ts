import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { systemClock } from '../lib/clock.ts';
import { createLog } from '../lib/log.ts';
import type { Db } from './index.ts';
import { migrate, openDatabase } from './index.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'kettlebird-open-'));
after(() => rmSync(dir, { recursive: true, force: true }));

function pragma(db: Db, name: string): unknown {
  const row = db.prepare(`PRAGMA ${name}`).get();
  return row === undefined ? undefined : Object.values(row)[0];
}

describe('openDatabase', () => {
  test('AC 3: the data file is opened in WAL mode, with its folder created', () => {
    const db = openDatabase(path.join(dir, 'new-folder', 'wal.sqlite'));
    try {
      assert.equal(pragma(db, 'journal_mode'), 'wal');
    } finally {
      db.close();
    }
  });

  test('db: synchronous is FULL, foreign keys are on, and the busy timeout is 5 s', () => {
    const db = openDatabase(path.join(dir, 'pragmas.sqlite'));
    try {
      assert.equal(pragma(db, 'synchronous'), 2);
      assert.equal(pragma(db, 'foreign_keys'), 1);
      assert.equal(pragma(db, 'busy_timeout'), 5000);
    } finally {
      db.close();
    }
  });

  test('db: a unit whose product does not exist is refused', async () => {
    const db = openDatabase(path.join(dir, 'foreign-keys.sqlite'));
    try {
      await migrate(db, {
        clock: systemClock,
        log: createLog({ clock: systemClock, write: () => {} }),
        takeBackup: () => Promise.reject(new Error('a fresh file takes no backup')),
      });
      assert.throws(
        () => db.prepare('INSERT INTO sellable_units (product_id, price_minor, stock) VALUES (999, 100, 1)').run(),
        /FOREIGN KEY/,
      );
    } finally {
      db.close();
    }
  });
});
