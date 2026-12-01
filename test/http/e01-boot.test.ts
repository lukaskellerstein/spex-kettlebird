// Runs the real store processes (src/main.ts, src/cli.ts) against a temp data file.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, test } from 'node:test';
import { defaultMigrationsDir } from '../../src/db/index.ts';
import { escapeHtml } from '../../src/web/kernel/index.ts';
import type { LogEntry, SpawnedStore } from '../harness.ts';
import { freePort, makeTempDir, spawnStore } from '../harness.ts';

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function tempStore(): { dir: string; dataFile: string } {
  const dir = makeTempDir('kettlebird-boot-');
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, dataFile: path.join(dir, 'data', 'kettlebird.sqlite') };
}

function startStore(env: Record<string, string>): SpawnedStore {
  const store = spawnStore('src/main.ts', [], env);
  cleanups.push(async () => {
    await store.stop();
  });
  return store;
}

async function runCli(args: string[], env: Record<string, string>): Promise<{ code: number | null; logs: LogEntry[]; stderr: string }> {
  const cli = spawnStore('src/cli.ts', args, env);
  const { code } = await cli.exited;
  return { code, logs: cli.logs(), stderr: cli.stderr() };
}

function readDb<T>(dataFile: string, read: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(dataFile, { readOnly: true });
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

function connectionRefused(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, host);
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(true));
  });
}

function fileHash(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

describe('E01 boot', () => {
  test('AC 3: one process creates the data file, migrates it in order, and listens on 127.0.0.1:PORT', async () => {
    const { dataFile } = tempStore();
    const port = await freePort();
    assert.equal(existsSync(dataFile), false);
    const store = startStore({ APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) });
    const listening = await store.waitForLog('server.listening');
    assert.equal(listening.host, '127.0.0.1');
    assert.equal(listening.port, port);
    assert.equal(store.logs().find((entry) => entry.msg === 'boot')?.appEnv, 'development');

    const applied = store.logs().filter((entry) => entry.msg === 'migration.applied').map((entry) => entry.name);
    assert.deepEqual(applied, migrationFiles());

    // Only the data file and SQLite's own -wal and -shm files sit in its folder.
    const allowed = new Set([path.basename(dataFile), `${path.basename(dataFile)}-wal`, `${path.basename(dataFile)}-shm`]);
    const files = readdirSync(path.dirname(dataFile));
    assert.ok(files.includes(path.basename(dataFile)));
    for (const file of files) assert.ok(allowed.has(file), `unexpected file ${file}`);

    readDb(dataFile, (db) => {
      assert.deepEqual(
        rows<{ name: string }>(db, 'SELECT name FROM schema_migrations ORDER BY applied_at, name').map((row) => row.name),
        migrationFiles(),
      );
      assert.deepEqual(rows(db, 'SELECT slug, kind FROM categories ORDER BY position'), [
        { slug: 'green', kind: 'tea' },
        { slug: 'black', kind: 'tea' },
        { slug: 'oolong', kind: 'tea' },
        { slug: 'herbal', kind: 'tea' },
        { slug: 'teaware', kind: 'teaware' },
      ]);
      assert.deepEqual(rows(db, 'SELECT COUNT(*) AS n FROM products'), [{ n: 0 }], 'no seed has run');
      const tables = rows<{ name: string; strict: number }>(
        db,
        "SELECT name, strict FROM pragma_table_list WHERE schema = 'main' AND name NOT LIKE 'sqlite_%'",
      );
      assert.deepEqual(tables.map((table) => table.name).sort(), ['categories', 'products', 'schema_migrations', 'sellable_units']);
      for (const table of tables) assert.equal(table.strict, 1, `${table.name} is STRICT`);
      assert.deepEqual(rows(db, 'PRAGMA journal_mode'), [{ journal_mode: 'wal' }]);
    });

    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(res.status, 200);
    await res.text();
    // Bound to 127.0.0.1 only: a wildcard (::) bind would accept this.
    assert.equal(await connectionRefused(port, '::1'), true, 'nothing listens on ::1');

    const stopped = await store.stop();
    assert.equal(stopped.code, 0);
    assert.ok(store.logs().some((entry) => entry.msg === 'server.stopped'));
    assert.equal(store.stderr(), '', 'no warning (type stripping or other) on stderr');
  });

  test('AC 4: a restart applies no migration twice and keeps every product', async () => {
    const { dataFile } = tempStore();
    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) };

    const first = startStore(env);
    await first.waitForLog('server.listening');
    assert.equal((await first.stop()).code, 0);

    const seeded = await runCli(['seed:dev'], env);
    assert.equal(seeded.code, 0);
    const done = seeded.logs.find((entry) => entry.msg === 'seed.done');
    assert.ok(typeof done?.added === 'number' && done.added > 0);
    assert.ok(!seeded.logs.some((entry) => entry.msg === 'migration.applied'), 'the CLI found nothing to migrate');

    const snapshot = () =>
      readDb(dataFile, (db) => ({
        migrations: rows(db, 'SELECT name, applied_at FROM schema_migrations ORDER BY name'),
        products: rows<{ id: number; name: string; hidden: number }>(db, 'SELECT * FROM products ORDER BY id'),
        units: rows<{ product_id: number; stock: number }>(db, 'SELECT * FROM sellable_units ORDER BY id'),
      }));
    const before = snapshot();
    assert.equal(before.migrations.length, migrationFiles().length);

    const second = startStore(env);
    await second.waitForLog('server.listening');
    assert.deepEqual(
      second.logs().filter((entry) => entry.msg === 'migration.applied'),
      [],
    );
    const body = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const positions = ['green', 'black', 'oolong', 'herbal', 'teaware'].map((slug) => body.indexOf(`id="kind-${slug}"`));
    for (const position of positions) assert.ok(position >= 0);
    assert.deepEqual([...positions].sort((a, b) => a - b), positions, 'the five kinds in order');
    const visible = before.products.filter((product) => product.hidden === 0);
    for (const product of visible) assert.ok(body.includes(escapeHtml(product.name)), product.name);
    const hidden = before.products.filter((product) => product.hidden === 1);
    assert.ok(hidden.length >= 1);
    for (const product of hidden) assert.ok(!body.includes(product.name), `${product.name} absent`);
    const outOfStock = visible.filter((product) =>
      before.units.some((unit) => unit.product_id === product.id && unit.stock === 0),
    );
    assert.ok(outOfStock.length >= 1);
    for (const product of outOfStock) {
      assert.ok(body.includes(`<li>${escapeHtml(product.name)} <span>Out of stock</span></li>`), product.name);
    }
    assert.equal((await second.stop()).code, 0);
    assert.deepEqual(snapshot(), before);
  });

  test('AC 5: a migration that fails at boot is rolled back, not recorded, and the store exits 1 without listening', async () => {
    const { dataFile } = tempStore();
    const port = await freePort();
    mkdirSync(path.dirname(dataFile), { recursive: true });
    const seedDb = new DatabaseSync(dataFile);
    seedDb.exec('CREATE TABLE categories (clash INTEGER) STRICT');
    seedDb.close();

    const store = spawnStore('src/main.ts', [], { APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) });
    const { code } = await store.exited;
    assert.equal(code, 1);
    const failed = store.logs().find((entry) => entry.msg === 'migration.failed');
    assert.match(String(failed?.stack), /categories already exists/);
    assert.ok(!store.logs().some((entry) => entry.msg === 'migration.applied' || entry.msg === 'server.listening'));
    assert.equal(await connectionRefused(port), true);
    readDb(dataFile, (db) => {
      assert.deepEqual(rows(db, 'SELECT name FROM schema_migrations'), []);
      assert.deepEqual(
        rows<{ name: string }>(db, "SELECT name FROM pragma_table_info('categories')").map((column) => column.name),
        ['clash'],
      );
    });
  });

  for (const value of [undefined, '', 'prod', 'Production', ' development']) {
    test(`AC 6: APP_ENV=${JSON.stringify(value)} exits non-zero, names APP_ENV and listens on no port`, async () => {
      const { dir, dataFile } = tempStore();
      const port = await freePort();
      const env: Record<string, string> = { DATA_FILE: dataFile, PORT: String(port) };
      if (value !== undefined) env.APP_ENV = value;
      const store = spawnStore('src/main.ts', [], env);
      const { code } = await store.exited;
      assert.notEqual(code, 0);
      assert.equal(code, 1);
      const problems = store.logs().filter((entry) => entry.msg === 'settings.invalid');
      assert.deepEqual(
        problems.map((entry) => entry.key),
        ['APP_ENV'],
      );
      assert.ok(!store.logs().some((entry) => entry.msg === 'server.listening'));
      if (value !== undefined && value !== '') {
        assert.ok(!store.stdout().includes(JSON.stringify(value)), 'the bad value is never logged');
      }
      assert.equal(await connectionRefused(port), true, 'nothing listens on PORT');
      assert.deepEqual(readdirSync(dir), [], 'no data file, no data folder');
    });
  }

  test('AC 11: seed:dev fills every kind, marks one unit out of stock, hides one product, and adds nothing the second time', async () => {
    const { dataFile } = tempStore();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile };
    const first = await runCli(['seed:dev'], env);
    assert.equal(first.code, 0);
    const added = first.logs.find((entry) => entry.msg === 'seed.done')?.added;
    assert.ok(typeof added === 'number' && added > 0);

    const counts = () =>
      readDb(dataFile, (db) => ({
        perKind: rows<{ slug: string; visible: number }>(
          db,
          `SELECT c.slug, COUNT(p.id) AS visible FROM categories c
             LEFT JOIN products p ON p.category_id = c.id AND p.hidden = 0
            GROUP BY c.id ORDER BY c.position`,
        ),
        zeroStock: rows<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM sellable_units WHERE stock = 0')[0]?.n ?? 0,
        hidden: rows<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM products WHERE hidden = 1')[0]?.n ?? 0,
        products: rows<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM products')[0]?.n ?? 0,
        units: rows<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM sellable_units')[0]?.n ?? 0,
      }));
    const after = counts();
    assert.equal(after.perKind.length, 5);
    for (const kind of after.perKind) assert.ok(kind.visible >= 1, `${kind.slug} has a visible product`);
    assert.ok(after.zeroStock >= 1);
    assert.ok(after.hidden >= 1);
    assert.equal(after.products, added);

    const second = await runCli(['seed:dev'], env);
    assert.equal(second.code, 0);
    assert.equal(second.logs.find((entry) => entry.msg === 'seed.done')?.added, 0);
    assert.deepEqual(counts(), after);
  });

  test('AC 11: under APP_ENV=production seed:dev refuses and changes nothing', async () => {
    const { dir, dataFile } = tempStore();
    assert.equal((await runCli(['seed:dev'], { APP_ENV: 'development', DATA_FILE: dataFile })).code, 0);
    const files = readdirSync(path.dirname(dataFile)).sort();
    const hash = fileHash(dataFile);

    const refused = await runCli(['seed:dev'], { APP_ENV: 'production', DATA_FILE: dataFile });
    assert.equal(refused.code, 1);
    assert.ok(refused.logs.some((entry) => entry.msg === 'cli.refused'));
    assert.ok(!refused.logs.some((entry) => entry.msg === 'seed.done'));
    assert.equal(fileHash(dataFile), hash, 'data file bytes unchanged');
    assert.deepEqual(readdirSync(path.dirname(dataFile)).sort(), files);

    const fresh = path.join(dir, 'never', 'created.sqlite');
    const refusedFresh = await runCli(['seed:dev'], { APP_ENV: 'production', DATA_FILE: fresh });
    assert.equal(refusedFresh.code, 1);
    assert.equal(existsSync(path.dirname(fresh)), false, 'the file is never opened');
  });

  test('boot: a DATA_FILE that is not an SQLite file exits 1 with db.open_failed and listens on no port', async () => {
    const { dataFile } = tempStore();
    const port = await freePort();
    mkdirSync(path.dirname(dataFile), { recursive: true });
    writeFileSync(dataFile, 'not an sqlite file\n'.repeat(20));
    const store = spawnStore('src/main.ts', [], { APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) });
    const { code } = await store.exited;
    assert.equal(code, 1);
    const failed = store.logs().find((entry) => entry.msg === 'db.open_failed');
    assert.equal(failed?.errstr, 'file is not a database');
    assert.equal(typeof failed?.errcode, 'number');
    assert.ok(!store.stdout().includes(dataFile), 'the path is never logged');
    assert.ok(!store.logs().some((entry) => entry.msg === 'server.listening'));
    assert.equal(await connectionRefused(port), true);
  });

  test('boot: a PORT already in use exits 1 with server.listen_failed', async () => {
    const { dataFile } = tempStore();
    const holder = createServer();
    await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => new Promise<void>((resolve) => holder.close(() => resolve())));
    const { port } = holder.address() as AddressInfo;
    const store = spawnStore('src/main.ts', [], { APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) });
    const { code } = await store.exited;
    assert.equal(code, 1);
    const failed = store.logs().find((entry) => entry.msg === 'server.listen_failed');
    assert.equal(failed?.code, 'EADDRINUSE');
    assert.ok(!store.logs().some((entry) => entry.msg === 'server.listening'));
  });

  test('cli: an unknown or missing command exits 2 and lists the known ones', async () => {
    for (const args of [[], ['nope']]) {
      const result = await runCli(args, { APP_ENV: 'development' });
      assert.equal(result.code, 2);
      const entry = result.logs.find((log) => log.msg === 'cli.unknown_command');
      assert.deepEqual(entry?.known, ['seed:dev']);
    }
  });
});
