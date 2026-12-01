// Story 1.3, through the real processes: the copy before an upgrade, the
// refusal of a newer data file, file-mode warnings, and the clean shutdown that
// keeps the request timing.

import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, test } from 'node:test';
import { defaultMigrationsDir, migrate, openDatabase } from '../../src/db/index.ts';
import { systemClock } from '../../src/lib/clock.ts';
import { createLog } from '../../src/lib/log.ts';
import { saveStoreSettings } from '../../src/store/index.ts';
import type { SpawnedStore } from '../harness.ts';
import { freePort, initArgs, insertTestProduct, makeTempDir, runCli, spawnStore, testStoreSettings } from '../harness.ts';

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function tempStore(): { dir: string; dataFile: string; backupDir: string } {
  const dir = makeTempDir('kettlebird-upgrade-');
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, dataFile: path.join(dir, 'data', 'kettlebird.sqlite'), backupDir: path.join(dir, 'backups') };
}

function startStore(env: Record<string, string>, options: { nodeArgs?: readonly string[] } = {}): SpawnedStore {
  const store = spawnStore('src/main.ts', [], env, options);
  cleanups.push(async () => {
    await store.stop();
  });
  return store;
}

function readDb<T>(file: string, read: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return read(db);
  } finally {
    db.close();
  }
}

function rows<T>(db: DatabaseSync, sql: string): T[] {
  return (db.prepare(sql).all() as object[]).map((row) => ({ ...row }) as T);
}

function migrationFiles(): string[] {
  return readdirSync(defaultMigrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort();
}

function connectionRefused(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(true));
  });
}

const quiet = createLog({ clock: systemClock, write: () => {} });

// A data file as the previous version of the code left it: every migration but
// the newest, the store's settings, and two products.
async function earlierVersionFile(dir: string, dataFile: string): Promise<{ earlier: string[]; newest: string }> {
  const all = migrationFiles();
  const newest = all.at(-1) ?? assert.fail('a migration');
  const earlier = all.slice(0, -1);
  const oldMigrations = path.join(dir, 'earlier-migrations');
  mkdirSync(oldMigrations);
  for (const name of earlier) copyFileSync(path.join(defaultMigrationsDir, name), path.join(oldMigrations, name));
  const db = openDatabase(dataFile);
  try {
    await migrate(db, {
      clock: systemClock,
      log: quiet,
      dir: oldMigrations,
      takeBackup: () => Promise.reject(new Error('a fresh file takes no backup')),
    });
    saveStoreSettings(db, testStoreSettings);
    insertTestProduct(db, { kind: 'green', name: 'Sencha Upgrade', stock: 4 });
    insertTestProduct(db, { kind: 'teaware', name: 'Gaiwan Upgrade', stock: 0 });
  } finally {
    db.close();
  }
  return { earlier, newest };
}

function messages(store: SpawnedStore): string[] {
  return store.logs().map((entry) => entry.msg);
}

describe('E01 upgrade', () => {
  test('story 1.3 AC 6: before applying a new migration, the store writes a consistent copy into BACKUP_DIR that holds the products and only the earlier migrations', async () => {
    const { dir, dataFile, backupDir } = tempStore();
    const { earlier, newest } = await earlierVersionFile(dir, dataFile);
    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, BACKUP_DIR: backupDir, PORT: String(port) };

    const store = startStore(env);
    await store.waitForLog('server.listening');
    const order = messages(store);
    const written = store.logs().find((entry) => entry.msg === 'backup.written');
    assert.ok(written, 'backup.written');
    assert.deepEqual(
      store.logs().filter((entry) => entry.msg === 'migration.applied').map((entry) => entry.name),
      [newest],
    );
    assert.ok(order.indexOf('backup.written') < order.indexOf('migration.applied'), 'the copy comes first');

    const name = String(written.file);
    assert.match(name, /^kettlebird-\d{8}T\d{6}\.sqlite$/);
    const stamp = /^kettlebird-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)\.sqlite$/.exec(name)?.slice(1).map(Number) ?? [];
    const [year = 0, month = 1, day = 0, hour = 0, minute = 0, second = 0] = stamp;
    const stampMs = Date.UTC(year, month - 1, day, hour, minute, second);
    assert.ok(Math.abs(Date.parse(String(written.time)) - stampMs) < 5000, 'named for the UTC time it was taken');
    assert.ok(!store.stdout().includes(backupDir), 'the folder is never logged');
    assert.deepEqual(readdirSync(backupDir), [name], 'one file, nothing beside it');
    const copy = path.join(backupDir, name);
    assert.equal(statSync(copy).mode & 0o777, 0o600);

    readDb(copy, (db) => {
      assert.deepEqual(rows(db, 'PRAGMA integrity_check'), [{ integrity_check: 'ok' }]);
      assert.deepEqual(rows(db, 'PRAGMA journal_mode'), [{ journal_mode: 'delete' }]);
      assert.deepEqual(
        rows<{ name: string }>(db, 'SELECT name FROM products ORDER BY id').map((row) => row.name),
        ['Sencha Upgrade', 'Gaiwan Upgrade'],
      );
      assert.deepEqual(
        rows<{ name: string }>(db, 'SELECT name FROM schema_migrations ORDER BY name').map((row) => row.name),
        earlier,
      );
    });
    assert.deepEqual(readdirSync(backupDir), [name], 'reading the copy left no -wal beside it');
    readDb(dataFile, (db) => {
      assert.deepEqual(
        rows<{ name: string }>(db, 'SELECT name FROM schema_migrations ORDER BY name').map((row) => row.name),
        migrationFiles(),
      );
    });
    assert.equal((await store.stop()).code, 0);

    // A start with nothing pending writes no copy.
    const again = startStore(env);
    await again.waitForLog('server.listening');
    assert.ok(!messages(again).includes('backup.written'));
    assert.deepEqual(readdirSync(backupDir), [name]);
    assert.equal((await again.stop()).code, 0);
  });

  test('story 1.3 AC 6: a brand-new data file gets no copy', async () => {
    const { dataFile, backupDir } = tempStore();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, BACKUP_DIR: backupDir, PORT: String(await freePort()) };
    const init = await runCli(initArgs(), env);
    assert.equal(init.code, 0, init.stdout);
    assert.equal(
      init.logs.filter((entry) => entry.msg === 'migration.applied').length,
      migrationFiles().length,
    );
    const store = startStore(env);
    await store.waitForLog('server.listening');
    assert.ok(!init.logs.some((entry) => entry.msg === 'backup.written'));
    assert.ok(!messages(store).includes('backup.written'));
    assert.equal(existsSync(backupDir), false, 'BACKUP_DIR never made');
  });

  test('story 1.3 AC 6: the CLI takes the same copy before it migrates an earlier file', async () => {
    const { dir, dataFile, backupDir } = tempStore();
    const { newest } = await earlierVersionFile(dir, dataFile);
    const seeded = await runCli(['seed:dev'], { APP_ENV: 'development', DATA_FILE: dataFile, BACKUP_DIR: backupDir });
    assert.equal(seeded.code, 0, seeded.stdout);
    const order = seeded.logs.map((entry) => entry.msg);
    assert.ok(order.indexOf('backup.written') >= 0 && order.indexOf('backup.written') < order.indexOf('migration.applied'));
    assert.deepEqual(
      seeded.logs.filter((entry) => entry.msg === 'migration.applied').map((entry) => entry.name),
      [newest],
    );
    assert.equal(readdirSync(backupDir).length, 1);
  });

  test('story 1.3 AC 6: when the copy cannot be written, nothing is applied and the store exits 1 without listening', async () => {
    const { dir, dataFile } = tempStore();
    await earlierVersionFile(dir, dataFile);
    // BACKUP_DIR's place is taken by a file.
    const blocked = path.join(dir, 'blocked');
    writeFileSync(blocked, 'x');
    const port = await freePort();
    const store = spawnStore('src/main.ts', [], { APP_ENV: 'development', DATA_FILE: dataFile, BACKUP_DIR: blocked, PORT: String(port) });
    assert.equal((await store.exited).code, 1);
    const failed = store.logs().find((entry) => entry.msg === 'backup.failed');
    assert.equal(failed?.level, 'error');
    assert.equal(typeof failed?.code, 'string');
    assert.ok(!store.stdout().includes(blocked), 'codes only, never the path');
    assert.ok(!messages(store).includes('migration.applied'));
    assert.ok(!messages(store).includes('server.listening'));
    assert.equal(await connectionRefused(port), true);
    readDb(dataFile, (db) => {
      assert.equal(rows(db, 'SELECT name FROM schema_migrations').length, migrationFiles().length - 1);
    });
  });
});

describe('E01 newer data file and file modes', () => {
  test('story 1.3 AC 7: a data file that records a migration the code does not know is refused: non-zero exit, the log names it, no port, no copy; init and seed:dev refuse it too', async () => {
    const { dir, dataFile, backupDir } = tempStore();
    const { earlier } = await earlierVersionFile(dir, dataFile);
    const db = new DatabaseSync(dataFile);
    db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run('9999-ops-from-the-future.sql', '2027-06-01T00:00:00.000Z');
    db.close();
    const recorded = (): string[] =>
      readDb(dataFile, (file) => rows<{ name: string }>(file, 'SELECT name FROM schema_migrations ORDER BY name').map((row) => row.name));
    const before = recorded();
    assert.deepEqual(before, [...earlier, '9999-ops-from-the-future.sql']);

    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, BACKUP_DIR: backupDir, PORT: String(port) };
    const store = spawnStore('src/main.ts', [], env);
    const { code } = await store.exited;
    assert.notEqual(code, 0);
    const unknown = store.logs().find((entry) => entry.msg === 'migration.unknown');
    assert.equal(unknown?.level, 'error');
    assert.deepEqual(unknown?.names, ['9999-ops-from-the-future.sql']);
    assert.ok(!messages(store).includes('server.listening'));
    assert.ok(!messages(store).includes('backup.written'));
    assert.ok(!messages(store).includes('migration.applied'));
    assert.equal(await connectionRefused(port), true, 'nothing listens on PORT');
    assert.equal(existsSync(backupDir), false, 'no copy');

    for (const args of [initArgs(), ['seed:dev']]) {
      const result = await runCli(args, env);
      assert.equal(result.code, 1, args[0]);
      assert.deepEqual(
        result.logs.find((entry) => entry.msg === 'migration.unknown')?.names,
        ['9999-ops-from-the-future.sql'],
        args[0],
      );
      assert.ok(!result.logs.some((entry) => entry.msg === 'init.done' || entry.msg === 'seed.done'), args[0]);
    }
    assert.deepEqual(recorded(), before, 'the file is unchanged');
    assert.equal(existsSync(backupDir), false);
  });

  test('story 1.3 AC 7: a data file, BACKUP_DIR and --env-file settings file readable by group or others each get a warning naming them, and the store still starts', async () => {
    const { dir, dataFile, backupDir } = tempStore();
    const port = await freePort();
    const settingsFile = path.join(dir, 'kettlebird.env');
    writeFileSync(
      settingsFile,
      ['APP_ENV=development', `PORT=${port}`, `DATA_FILE=${dataFile}`, `BACKUP_DIR=${backupDir}`, `PUBLIC_ORIGIN=http://localhost:${port}`, ''].join('\n'),
    );
    const init = await runCli(initArgs(), {}, { nodeArgs: [`--env-file=${settingsFile}`] });
    assert.equal(init.code, 0, init.stdout);
    mkdirSync(backupDir);
    chmodSync(settingsFile, 0o644);
    chmodSync(dataFile, 0o644);
    chmodSync(backupDir, 0o755);

    const loose = startStore({}, { nodeArgs: [`--env-file=${settingsFile}`] });
    await loose.waitForLog('server.listening');
    assert.deepEqual(
      loose
        .logs()
        .filter((entry) => entry.msg === 'file.readable_by_others')
        .map((entry) => [entry.level, entry.what, entry.mode]),
      [
        ['warn', 'DATA_FILE', '0644'],
        ['warn', 'BACKUP_DIR', '0755'],
        ['warn', 'settings file', '0644'],
      ],
    );
    assert.ok(!loose.stdout().includes(dir), 'no path is logged');
    const res = await fetch(`http://localhost:${port}/`);
    assert.equal(res.status, 200, 'it still serves');
    await res.text();
    assert.equal((await loose.stop()).code, 0);

    chmodSync(settingsFile, 0o600);
    chmodSync(dataFile, 0o600);
    chmodSync(backupDir, 0o700);
    const tight = startStore({}, { nodeArgs: ['--env-file', settingsFile] });
    await tight.waitForLog('server.listening');
    assert.ok(!messages(tight).includes('file.readable_by_others'));
    assert.equal((await tight.stop()).code, 0);
  });
});

describe('E01 shutdown', () => {
  test('story 1.3 AC 4: on SIGTERM the store closes even an idle keep-alive connection, flushes the timing, and exits 0 within 10 s; a restart finds the counts in the data file', async () => {
    const { dataFile, backupDir } = tempStore();
    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, BACKUP_DIR: backupDir, PORT: String(port) };
    assert.equal((await runCli(initArgs(), env)).code, 0);
    const store = startStore(env);
    await store.waitForLog('server.listening');

    const shopRequests = 7;
    for (let i = 0; i < shopRequests; i += 1) await (await fetch(`http://localhost:${port}/`)).text();
    await (await fetch(`http://localhost:${port}/health`)).text();

    // One more request on a raw connection that then stays open and idle.
    const idle = connect(port, '127.0.0.1');
    const idleClosed = new Promise<void>((resolve) => idle.once('close', () => resolve()));
    idle.on('error', () => {});
    const answered = new Promise<void>((resolve) => {
      let received = '';
      idle.setEncoding('utf8');
      idle.on('data', (chunk: string) => {
        received += chunk;
        if (received.endsWith('ok')) resolve();
      });
    });
    idle.write(`GET /health HTTP/1.1\r\nHost: localhost:${port}\r\n\r\n`);
    await answered;
    const requestLines = (): number => store.logs().filter((entry) => entry.msg === 'request').length;
    for (let waited = 0; requestLines() < shopRequests + 2 && waited < 2000; waited += 10) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(requestLines(), shopRequests + 2, 'one request line per request on stdout');

    const started = performance.now();
    const { code } = await store.stop();
    const took = performance.now() - started;
    assert.equal(code, 0);
    assert.ok(took < 10_000, `exited after ${Math.round(took)} ms`);
    await idleClosed;
    const order = messages(store);
    assert.ok(order.includes('server.stopping'));
    assert.ok(order.indexOf('server.stopping') < order.indexOf('server.stopped'));
    assert.ok(!order.includes('timing.flush_failed'));
    assert.equal(await connectionRefused(port), true, 'the port is closed');

    const restarted = startStore(env);
    await restarted.waitForLog('server.listening');
    const counts = readDb(dataFile, (db) =>
      rows<{ label: string; n: number }>(db, 'SELECT label, SUM(count) AS n FROM request_timings GROUP BY label ORDER BY label'),
    );
    assert.deepEqual(counts, [
      { label: 'shop', n: shopRequests },
      { label: 'system', n: 2 },
    ]);
    assert.equal((await restarted.stop()).code, 0);
  });

  test('story 1.3 AC 4: a timing flush that fails at shutdown is logged by code, and shutdown still ends with exit 0', async () => {
    const { dataFile, backupDir } = tempStore();
    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, BACKUP_DIR: backupDir, PORT: String(port) };
    assert.equal((await runCli(initArgs(), env)).code, 0);
    const store = startStore(env);
    await store.waitForLog('server.listening');
    await (await fetch(`http://localhost:${port}/`)).text();
    // Another connection takes the table away while the store runs.
    const other = new DatabaseSync(dataFile);
    other.exec('ALTER TABLE request_timings RENAME TO request_timings_gone');
    other.close();

    const { code } = await store.stop();
    assert.equal(code, 0);
    const failed = store.logs().find((entry) => entry.msg === 'timing.flush_failed');
    assert.equal(failed?.level, 'error');
    assert.equal(failed?.code, 'ERR_SQLITE_ERROR');
    assert.ok(!store.stdout().includes('no such table'), 'codes only, never the message');
    const order = messages(store);
    assert.ok(order.indexOf('timing.flush_failed') < order.indexOf('server.stopped'));
  });
});
