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
import type { StoreSettings } from '../../src/store/index.ts';
import { escapeHtml } from '../../src/web/kernel/index.ts';
import type { SpawnedStore } from '../harness.ts';
import { freePort, initArgs, makeTempDir, runCli, spawnStore, testStoreSettings } from '../harness.ts';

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

function settingsRows(dataFile: string): unknown[] {
  return readDb(dataFile, (db) => rows(db, 'SELECT * FROM store_settings'));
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

function intlPrice(settings: StoreSettings, minor: number): string {
  const format = new Intl.NumberFormat(settings.locale, { style: 'currency', currency: settings.currency });
  return format.format(minor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

const yenSettings: StoreSettings = { currency: 'JPY', homeCountry: 'JP', locale: 'ja-JP', timeZone: 'Asia/Tokyo' };

describe('E01 boot', () => {
  test('AC 3: one process creates the data file and migrates it in order; after init it listens on 127.0.0.1:PORT', async () => {
    const { dataFile } = tempStore();
    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) };
    assert.equal(existsSync(dataFile), false);

    // The first start on the empty path creates and migrates the file, then
    // stops at the settings gate (story 1.2).
    const first = spawnStore('src/main.ts', [], env);
    assert.equal((await first.exited).code, 1);
    assert.equal(first.logs().find((entry) => entry.msg === 'boot')?.appEnv, 'development');
    const applied = first.logs().filter((entry) => entry.msg === 'migration.applied').map((entry) => entry.name);
    assert.deepEqual(applied, migrationFiles());
    assert.ok(first.logs().some((entry) => entry.msg === 'store.settings_missing'));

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
      assert.deepEqual(tables.map((table) => table.name).sort(), [
        'categories',
        'photos',
        'products',
        'request_timings',
        'schema_migrations',
        'sellable_units',
        'store_settings',
      ]);
      for (const table of tables) assert.equal(table.strict, 1, `${table.name} is STRICT`);
      assert.deepEqual(rows(db, 'PRAGMA journal_mode'), [{ journal_mode: 'wal' }]);
    });

    const init = await runCli(initArgs(), env);
    assert.equal(init.code, 0, init.stdout);

    const store = startStore(env);
    const listening = await store.waitForLog('server.listening');
    assert.equal(listening.host, '127.0.0.1');
    assert.equal(listening.port, port);
    assert.deepEqual(
      store.logs().filter((entry) => entry.msg === 'migration.applied'),
      [],
      'the second start applies nothing',
    );

    const res = await fetch(`http://localhost:${port}/`);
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
    assert.equal((await runCli(initArgs(), env)).code, 0);

    const first = startStore(env);
    await first.waitForLog('server.listening');
    assert.equal((await first.stop()).code, 0);

    const seeded = await runCli(['seed:dev'], env);
    assert.equal(seeded.code, 0);
    const done = seeded.logs.find((entry) => entry.msg === 'seed.done');
    assert.ok(typeof done?.added === 'number' && done.added > 0);
    assert.equal(done.filled, 0);
    assert.ok(!seeded.logs.some((entry) => entry.msg === 'migration.applied'), 'the CLI found nothing to migrate');

    const snapshot = () =>
      readDb(dataFile, (db) => ({
        migrations: rows(db, 'SELECT name, applied_at FROM schema_migrations ORDER BY name'),
        products: rows<{ id: number; slug: string; name: string; hidden: number }>(db, 'SELECT * FROM products ORDER BY id'),
        units: rows<{ product_id: number; stock: number }>(db, 'SELECT * FROM sellable_units ORDER BY id'),
        photos: rows(db, 'SELECT id, product_id, sha256 FROM photos ORDER BY id'),
        settings: rows(db, 'SELECT * FROM store_settings'),
      }));
    const before = snapshot();
    assert.equal(before.migrations.length, migrationFiles().length);

    const second = startStore(env);
    await second.waitForLog('server.listening');
    assert.deepEqual(
      second.logs().filter((entry) => entry.msg === 'migration.applied'),
      [],
    );
    const body = await (await fetch(`http://localhost:${port}/`)).text();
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
      const item = `<li><a href="/product/${product.slug}">${escapeHtml(product.name)}</a> <span>Out of stock</span></li>`;
      assert.ok(body.includes(item), product.name);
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
        photos: rows<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM photos')[0]?.n ?? 0,
      }));
    const after = counts();
    assert.equal(after.perKind.length, 5);
    for (const kind of after.perKind) assert.ok(kind.visible >= 1, `${kind.slug} has a visible product`);
    assert.ok(after.zeroStock >= 1);
    assert.ok(after.hidden >= 1);
    assert.equal(after.products, added);
    assert.equal(after.photos, added);

    const second = await runCli(['seed:dev'], env);
    assert.equal(second.code, 0);
    const secondDone = second.logs.find((entry) => entry.msg === 'seed.done');
    assert.deepEqual([secondDone?.added, secondDone?.filled], [0, 0]);
    assert.deepEqual(counts(), after);
  });

  test('AC 11: under APP_ENV=production seed:dev refuses and changes nothing', async () => {
    const { dir, dataFile } = tempStore();
    assert.equal((await runCli(['seed:dev'], { APP_ENV: 'development', DATA_FILE: dataFile })).code, 0);
    const files = readdirSync(path.dirname(dataFile)).sort();
    const hash = fileHash(dataFile);

    const production = { APP_ENV: 'production', PUBLIC_ORIGIN: 'https://shop.example', BACKUP_DIR: path.join(dir, 'backups') };
    const refused = await runCli(['seed:dev'], { ...production, DATA_FILE: dataFile });
    assert.equal(refused.code, 1);
    assert.ok(refused.logs.some((entry) => entry.msg === 'cli.refused'));
    assert.ok(!refused.logs.some((entry) => entry.msg === 'seed.done'));
    assert.equal(fileHash(dataFile), hash, 'data file bytes unchanged');
    assert.deepEqual(readdirSync(path.dirname(dataFile)).sort(), files);

    const fresh = path.join(dir, 'never', 'created.sqlite');
    const refusedFresh = await runCli(['seed:dev'], { ...production, DATA_FILE: fresh });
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
    assert.equal((await runCli(initArgs(), { APP_ENV: 'development', DATA_FILE: dataFile })).code, 0);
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
      assert.deepEqual(entry?.known, ['init', 'seed:dev']);
    }
  });
});

// The init arguments with one option's value replaced, or the option left out.
function initWith(option: string, value: string | null): string[] {
  const args = initArgs();
  const at = args.indexOf(option);
  assert.ok(at > 0, option);
  if (value === null) args.splice(at, 2);
  else args[at + 1] = value;
  return args;
}

const refusals: { option: string; field: string; value: string | null }[] = [
  { option: '--currency', field: 'currency', value: 'XYZ' },
  { option: '--currency', field: 'currency', value: 'DEM' },
  { option: '--country', field: 'homeCountry', value: 'XX' },
  { option: '--country', field: 'homeCountry', value: 'UK' },
  { option: '--country', field: 'homeCountry', value: 'EU' },
  { option: '--locale', field: 'locale', value: 'xx' },
  { option: '--locale', field: 'locale', value: 'en_US' },
  { option: '--locale', field: 'locale', value: 'de-XX' },
  { option: '--time-zone', field: 'timeZone', value: 'Mars/Base' },
  { option: '--time-zone', field: 'timeZone', value: '+01:00' },
  { option: '--currency', field: 'currency', value: null },
  { option: '--country', field: 'homeCountry', value: null },
  { option: '--locale', field: 'locale', value: null },
  { option: '--time-zone', field: 'timeZone', value: null },
];

describe('E01 store settings', () => {
  test('story 1.2 AC 1: with no settings the store creates and migrates its file, exits 1 naming npm run cli -- init, and listens on no port', async () => {
    const { dataFile } = tempStore();
    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) };
    for (const [round, expectedMigrations] of [
      ['empty path', migrationFiles()],
      ['migrated file', []],
    ] as const) {
      const store = spawnStore('src/main.ts', [], env);
      const { code } = await store.exited;
      assert.equal(code, 1, round);
      assert.deepEqual(
        store.logs().filter((entry) => entry.msg === 'migration.applied').map((entry) => entry.name),
        expectedMigrations,
        round,
      );
      const missing = store.logs().find((entry) => entry.msg === 'store.settings_missing');
      assert.equal(missing?.level, 'error', round);
      const fields = Object.values(missing ?? {}).filter((field): field is string => typeof field === 'string');
      assert.ok(
        fields.some((field) => field.includes('npm run cli -- init')),
        `${round}: the log tells the operator to run npm run cli -- init`,
      );
      // `npm run cli` always runs as development, so production gets its own form.
      assert.ok(
        fields.some((field) => field.includes('node --env-file=<settings file> src/cli.ts init --currency')),
        `${round}: the log also names the production form`,
      );
      assert.ok(!store.logs().some((entry) => entry.msg === 'server.listening'), round);
      assert.equal(await connectionRefused(port), true, `${round}: nothing listens on PORT`);
      readDb(dataFile, (db) => {
        assert.equal(rows(db, 'SELECT name FROM schema_migrations').length, migrationFiles().length, round);
      });
      assert.deepEqual(settingsRows(dataFile), [], round);
    }
  });

  test('story 1.2 AC 2: init on an empty path creates and migrates the file, records the four settings, and the next start serves', async () => {
    const { dataFile } = tempStore();
    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) };
    const init = await runCli(['init', '--currency', 'eur', '--country', 'de', '--locale', 'de-de', '--time-zone', 'europe/berlin'], env);
    assert.equal(init.code, 0, init.stdout);
    assert.deepEqual(
      init.logs.filter((entry) => entry.msg === 'migration.applied').map((entry) => entry.name),
      migrationFiles(),
    );
    const done = init.logs.find((entry) => entry.msg === 'init.done');
    assert.deepEqual(
      { currency: done?.currency, homeCountry: done?.homeCountry, locale: done?.locale, timeZone: done?.timeZone },
      testStoreSettings,
    );
    assert.deepEqual(settingsRows(dataFile), [
      { id: 1, currency: 'EUR', home_country: 'DE', locale: 'de-DE', time_zone: 'Europe/Berlin' },
    ]);

    const store = startStore(env);
    await store.waitForLog('server.listening');
    const res = await fetch(`http://localhost:${port}/`);
    assert.equal(res.status, 200);
    await res.text();
  });

  test('story 1.2 AC 2: init on a migrated store records the settings without migrating again', async () => {
    const { dataFile } = tempStore();
    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) };
    const refused = spawnStore('src/main.ts', [], env);
    assert.equal((await refused.exited).code, 1);

    const init = await runCli(initArgs(), env);
    assert.equal(init.code, 0, init.stdout);
    assert.deepEqual(
      init.logs.filter((entry) => entry.msg === 'migration.applied'),
      [],
    );
    assert.ok(init.logs.some((entry) => entry.msg === 'init.done'));
    assert.equal(settingsRows(dataFile).length, 1);

    const store = startStore(env);
    await store.waitForLog('server.listening');
    assert.equal((await store.stop()).code, 0);
  });

  test('story 1.2 AC 2: init refuses each unknown value, naming it; an empty path stays empty and an existing store is unchanged', async () => {
    const { dir } = tempStore();
    const results = await Promise.all(
      refusals.map((refusal, i) =>
        runCli(initWith(refusal.option, refusal.value), {
          APP_ENV: 'development',
          DATA_FILE: path.join(dir, `case-${i}`, 'kettlebird.sqlite'),
        }),
      ),
    );
    results.forEach((result, i) => {
      const refusal = refusals[i];
      const label = `${refusal?.option} ${String(refusal?.value)}`;
      assert.equal(result.code, 1, label);
      const invalid = result.logs.filter((entry) => entry.msg === 'init.invalid');
      assert.deepEqual(
        invalid.map((entry) => ({ field: entry.field, value: entry.value })),
        [{ field: refusal?.field, value: refusal?.value }],
        label,
      );
      assert.ok(typeof invalid[0]?.reason === 'string' && invalid[0].reason.length > 0, label);
      assert.ok(!result.logs.some((entry) => entry.msg === 'init.done' || entry.msg === 'migration.applied'), label);
    });
    assert.deepEqual(readdirSync(dir), [], 'no data file and no data folder was created');

    // An existing store keeps its settings and its bytes.
    const existing = path.join(dir, 'existing', 'kettlebird.sqlite');
    const env = { APP_ENV: 'development', DATA_FILE: existing };
    assert.equal((await runCli(initArgs(), env)).code, 0);
    const rowBefore = settingsRows(existing);
    const hash = fileHash(existing);
    const again = await Promise.all(refusals.map((refusal) => runCli(initWith(refusal.option, refusal.value), env)));
    for (const result of again) assert.equal(result.code, 1);
    assert.deepEqual(settingsRows(existing), rowBefore);
    assert.equal(fileHash(existing), hash, 'the data file was never written');
  });

  test('story 1.2 AC 2: every bad value is reported at once', async () => {
    const { dir, dataFile } = tempStore();
    const result = await runCli(
      ['init', '--currency', 'XYZ', '--country', 'UK', '--locale', 'en_US', '--time-zone', 'Mars/Base'],
      { APP_ENV: 'development', DATA_FILE: dataFile },
    );
    assert.equal(result.code, 1);
    assert.deepEqual(
      result.logs.filter((entry) => entry.msg === 'init.invalid').map((entry) => [entry.field, entry.value]),
      [
        ['currency', 'XYZ'],
        ['homeCountry', 'UK'],
        ['locale', 'en_US'],
        ['timeZone', 'Mars/Base'],
      ],
    );
    assert.deepEqual(readdirSync(dir), []);
  });

  test('story 1.2 AC 2: an unknown option, a stray argument or an option with no value exits 2 with cli.usage and records nothing', async () => {
    const { dir, dataFile } = tempStore();
    for (const args of [[...initArgs(), '--bogus', 'x'], [...initArgs(), 'stray'], ['init', '--currency']]) {
      const result = await runCli(args, { APP_ENV: 'development', DATA_FILE: dataFile });
      assert.equal(result.code, 2, args.join(' '));
      const usage = result.logs.find((entry) => entry.msg === 'cli.usage');
      assert.equal(usage?.command, 'init', args.join(' '));
      assert.ok(typeof usage?.reason === 'string' && usage.reason.length > 0);
      assert.ok(!result.logs.some((entry) => entry.msg === 'init.done'));
    }
    assert.deepEqual(readdirSync(dir), []);
  });

  test('story 1.2 AC 2, 3, 4, 8: a dev store set up with init and seed:dev links to product pages whose photo loads; init again with JPY shows yen', async () => {
    const { dataFile } = tempStore();
    const port = await freePort();
    const env = { APP_ENV: 'development', DATA_FILE: dataFile, PORT: String(port) };
    const base = `http://localhost:${port}`;
    assert.equal((await runCli(initArgs(), env)).code, 0);
    assert.equal((await runCli(['seed:dev'], env)).code, 0);
    const unit = readDb(dataFile, (db) =>
      rows<{ slug: string; name: string; price_minor: number }>(
        db,
        `SELECT p.slug, p.name, u.price_minor FROM products p JOIN sellable_units u ON u.product_id = p.id
          WHERE p.hidden = 0 ORDER BY p.id LIMIT 1`,
      ),
    )[0];
    assert.ok(unit);

    const euroStore = startStore(env);
    await euroStore.waitForLog('server.listening');
    const listing = await (await fetch(`${base}/`)).text();
    const link = /<a href="(\/product\/[a-z0-9-]+)">/.exec(listing)?.[1];
    assert.ok(link, 'the listing links a product page');
    const page = await fetch(`${base}${link}`);
    assert.equal(page.status, 200);
    const pageBody = await page.text();
    const src = /<img src="(\/photos\/[^"]+)" alt="[^"]+">/.exec(pageBody)?.[1];
    assert.ok(src, 'the product page shows a photo');
    const photo = await fetch(`${base}${src}`);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/png');
    assert.ok((await photo.arrayBuffer()).byteLength > 0);

    const euroPage = await (await fetch(`${base}/product/${unit.slug}`)).text();
    assert.ok(euroPage.includes(`<span class="price">${intlPrice(testStoreSettings, unit.price_minor)}</span>`));
    assert.equal((await euroStore.stop()).code, 0);

    const yen = await runCli(initArgs(yenSettings), env);
    assert.equal(yen.code, 0);
    assert.deepEqual(settingsRows(dataFile), [
      { id: 1, currency: 'JPY', home_country: 'JP', locale: 'ja-JP', time_zone: 'Asia/Tokyo' },
    ]);
    const yenStore = startStore(env);
    await yenStore.waitForLog('server.listening');
    const yenPage = await (await fetch(`${base}/product/${unit.slug}`)).text();
    const yenPrice = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' }).format(unit.price_minor);
    assert.ok(yenPage.includes(`<span class="price">${yenPrice}</span>`), yenPrice);
    assert.ok(!yenPage.includes('€'));
    assert.equal((await yenStore.stop()).code, 0);
  });
});
