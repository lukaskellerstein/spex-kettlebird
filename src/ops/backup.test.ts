import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, test } from 'node:test';
import { createTestClock } from '../../test/harness.ts';
import type { Db } from '../db/index.ts';
import { openDatabase } from '../db/index.ts';
import type { LogFields } from '../lib/log.ts';
import { createLog } from '../lib/log.ts';
import { backup, backupFileName } from './index.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function setup(): { root: string; db: Db; dir: string; lines: LogFields[]; options: Parameters<typeof backup>[1] } {
  const root = mkdtempSync(path.join(tmpdir(), 'kettlebird-backup-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const db = openDatabase(path.join(root, 'data', 'store.sqlite'));
  cleanups.push(() => db.close());
  db.exec('CREATE TABLE teas (name TEXT NOT NULL) STRICT');
  db.prepare('INSERT INTO teas (name) VALUES (?), (?)').run('Sencha', 'Assam');
  const clock = createTestClock({ frozenAt: '2026-12-01T09:05:07.123Z' });
  const lines: LogFields[] = [];
  const log = createLog({ clock, write: (line) => lines.push(JSON.parse(line) as LogFields) });
  const dir = path.join(root, 'backups');
  return { root, db, dir, lines, options: { dir, clock, log } };
}

describe('backup', () => {
  test('ops: the name carries the UTC time to the second', () => {
    assert.equal(backupFileName(new Date('2026-12-01T09:05:07.999Z')), 'kettlebird-20261201T090507.sqlite');
    assert.equal(backupFileName(new Date('2027-01-31T23:59:59.000Z')), 'kettlebird-20270131T235959.sqlite');
  });

  test('story 1.3 AC 6: a backup is one 0600 file in rollback-journal mode that passes integrity_check and holds the data', async () => {
    const { db, dir, lines, options } = setup();
    // Uncheckpointed WAL content must be in the copy too.
    db.prepare('INSERT INTO teas (name) VALUES (?)').run('Oolong');
    const name = await backup(db, options);
    assert.equal(name, 'kettlebird-20261201T090507.sqlite');
    assert.deepEqual(readdirSync(dir), [name], 'one file: no .partial, -wal or -shm');
    const file = path.join(dir, name);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(statSync(dir).mode & 0o077, 0, 'the folder is the owner’s only');

    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      assert.deepEqual({ ...copy.prepare('PRAGMA integrity_check').get() }, { integrity_check: 'ok' });
      assert.deepEqual({ ...copy.prepare('PRAGMA journal_mode').get() }, { journal_mode: 'delete' });
      assert.deepEqual(
        (copy.prepare('SELECT name FROM teas ORDER BY rowid').all() as { name: string }[]).map((row) => row.name),
        ['Sencha', 'Assam', 'Oolong'],
      );
    } finally {
      copy.close();
    }
    assert.deepEqual(readdirSync(dir), [name], 'reading it made no -wal');
    assert.deepEqual(
      lines.map((line) => [line.msg, line.file]),
      [['backup.written', name]],
    );
  });

  test('story 1.3 AC 6: a backup refuses a name that already exists and keeps the existing file', async () => {
    const { db, dir, lines, options } = setup();
    mkdirSync(dir);
    const existing = path.join(dir, 'kettlebird-20261201T090507.sqlite');
    writeFileSync(existing, 'keep me');
    await assert.rejects(backup(db, options), (error: Error & { code?: unknown }) => {
      assert.equal(error.message, 'backup failed');
      assert.equal(error.code, 'EEXIST');
      return true;
    });
    assert.deepEqual(readdirSync(dir), ['kettlebird-20261201T090507.sqlite']);
    assert.equal(statSync(existing).size, 'keep me'.length);
    assert.deepEqual(
      lines.map((line) => [line.level, line.msg, line.code]),
      [['error', 'backup.failed', 'EEXIST']],
    );
  });

  test('story 1.3 AC 6: a failed backup leaves no partial file, and logs and throws codes only, never the path', async () => {
    const { root, db, lines, options } = setup();
    // The backup folder's place is taken by a file, so it cannot be made.
    const blocked = path.join(root, 'blocked-secret-path');
    writeFileSync(blocked, 'x');
    await assert.rejects(backup(db, { ...options, dir: path.join(blocked, 'backups') }), (error: Error) => {
      assert.equal(error.message, 'backup failed');
      assert.doesNotMatch(String(error.stack), /blocked-secret-path/);
      return true;
    });
    const failed = lines.find((line) => line.msg === 'backup.failed');
    assert.equal(failed?.level, 'error');
    assert.equal(typeof failed?.code, 'string');
    assert.doesNotMatch(JSON.stringify(lines), /blocked-secret-path/);

    // The copy itself fails: the folder exists but cannot be written.
    const { db: db2, dir, lines: lines2, options: options2 } = setup();
    mkdirSync(dir, { mode: 0o500 });
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    await assert.rejects(backup(db2, options2), /backup failed/);
    assert.deepEqual(readdirSync(dir), [], 'no .partial left');
    assert.equal(lines2.find((line) => line.msg === 'backup.failed')?.errcode, 14);
    assert.ok(!existsSync(path.join(dir, 'kettlebird-20261201T090507.sqlite')));
  });
});
