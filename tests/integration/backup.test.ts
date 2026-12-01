// Spec app-runtime: Backup with one command (while the store runs; never
// overwrites); Restore from a backup; One data file (move the data file).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backupBaseName, makeBackup } from '../../src/commands/backup.ts';
import { OPEN_LINE, runStore, tempDir } from '../helpers.ts';

const senchaCard = (page: string) => page.split('<article').find((c) => c.includes('>sencha</h3>')) ?? '';

function setSenchaStock(dbPath: string, stock: number): void {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare(`UPDATE products SET stock = ? WHERE name = 'sencha'`).run(stock);
  db.close();
}

test('the backup name has the local date and time', () => {
  assert.equal(backupBaseName(new Date(2026, 11, 1, 14, 30, 5)), 'kettlebird-2026-12-01-143005');
});

test('`backup` while the store runs makes a new file, prints its path, and the store keeps answering', async (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'data', 'kettlebird.db');
  const backupDir = path.join(dir, 'backups');
  const env = { KETTLEBIRD_DB: dbPath, KETTLEBIRD_BACKUP_DIR: backupDir };
  const store = runStore(t, env);
  const [, port] = await store.waitFor(OPEN_LINE);

  const backup = runStore(t, env, 'backup');
  const { code } = await backup.exited;
  assert.equal(code, 0, backup.output());
  const [, printed] = backup.stdout().match(/Backup made: (\S+)/) ?? [];
  assert.ok(printed);
  const files = fs.readdirSync(backupDir);
  assert.equal(files.length, 1);
  assert.match(files[0]!, /^kettlebird-\d{4}-\d{2}-\d{2}-\d{6}\.db$/);
  assert.equal(printed, path.join(backupDir, files[0]!));

  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);

  // The backup is a complete data file on its own.
  const copy = new DatabaseSync(printed, { readOnly: true });
  assert.equal((copy.prepare('SELECT count(*) AS n FROM products').get() as { n: number }).n, 6);
  assert.equal((copy.prepare('SELECT count(*) AS n FROM photos').get() as { n: number }).n, 5);
  copy.close();
});

test('two backups in the same second make two files', (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'k.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE t (x); INSERT INTO t VALUES (1);');
  db.close();
  const now = new Date(2026, 11, 1, 14, 30, 5);
  const first = makeBackup(dbPath, path.join(dir, 'b'), now);
  const second = makeBackup(dbPath, path.join(dir, 'b'), now);
  const third = makeBackup(dbPath, path.join(dir, 'b'), now);
  assert.equal(path.basename(first), 'kettlebird-2026-12-01-143005.db');
  assert.equal(path.basename(second), 'kettlebird-2026-12-01-143005-2.db');
  assert.equal(path.basename(third), 'kettlebird-2026-12-01-143005-3.db');
});

test('with no data file, `backup` says to start the store once, and exits 1', async (t) => {
  const dir = tempDir(t);
  const run = runStore(t, { KETTLEBIRD_DB: path.join(dir, 'none.db'), KETTLEBIRD_BACKUP_DIR: path.join(dir, 'b') }, 'backup');
  assert.equal((await run.exited).code, 1);
  assert.match(run.stderr(), /nothing to back up/);
  assert.match(run.stderr(), /npm start/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('restore: stop, copy the backup over the data file, start, and the old data shows', async (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'kettlebird.db');
  const env = { KETTLEBIRD_DB: dbPath, KETTLEBIRD_BACKUP_DIR: path.join(dir, 'backups') };

  const first = runStore(t, env);
  await first.waitFor(OPEN_LINE);
  const backup = runStore(t, env, 'backup');
  assert.equal((await backup.exited).code, 0);
  const [, backupFile] = backup.stdout().match(/Backup made: (\S+)/) ?? [];
  setSenchaStock(dbPath, 0); // a change after the backup
  first.kill('SIGINT');
  assert.equal((await first.exited).code, 0);

  fs.copyFileSync(backupFile!, dbPath);

  const second = runStore(t, env);
  const [, port] = await second.waitFor(OPEN_LINE);
  assert.match(senchaCard(await (await fetch(`http://127.0.0.1:${port}/`)).text()), />In stock</);
});

test('the data file alone, moved to another place, shows the same catalog', async (t) => {
  const first = path.join(tempDir(t), 'kettlebird.db');
  const a = runStore(t, { KETTLEBIRD_DB: first });
  const [, portA] = await a.waitFor(OPEN_LINE);
  setSenchaStock(first, 0);
  const pageA = await (await fetch(`http://127.0.0.1:${portA}/`)).text();
  a.kill('SIGINT');
  assert.equal((await a.exited).code, 0);

  const moved = path.join(tempDir(t), 'elsewhere.db');
  fs.copyFileSync(first, moved);
  const b = runStore(t, { KETTLEBIRD_DB: moved, KETTLEBIRD_SEED_DIR: '/nonexistent' });
  const [, portB] = await b.waitFor(OPEN_LINE);
  const pageB = await (await fetch(`http://127.0.0.1:${portB}/`)).text();
  assert.equal(pageB, pageA);
  const photo = /src="(\/photos\/\d+)"/.exec(pageB)?.[1];
  assert.equal((await fetch(`http://127.0.0.1:${portB}${photo}`)).status, 200);
});
