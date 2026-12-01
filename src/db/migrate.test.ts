import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import type { Clock } from '../lib/clock.ts';
import type { Log } from '../lib/log.ts';
import { createLog } from '../lib/log.ts';
import type { Db, MigrateOptions } from './index.ts';
import { defaultMigrationsDir, migrate, openDatabase } from './index.ts';

const fixedClock: Clock = { now: () => new Date('2026-12-01T10:00:00.123Z'), monotonicMs: () => 0 };

// For files that must never take a backup: fresh ones, or ones with nothing pending.
const noBackup: MigrateOptions['takeBackup'] = () => Promise.reject(new Error('no backup expected'));

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function setup(files: Record<string, string>): {
  db: Db;
  dir: string;
  file: string;
  log: Log;
  lines: Record<string, unknown>[];
} {
  const dir = mkdtempSync(path.join(tmpdir(), 'kettlebird-migrate-'));
  const migrations = path.join(dir, 'migrations');
  writeFiles(migrations, files);
  const file = path.join(dir, 'store.sqlite');
  const db = openDatabase(file);
  const lines: Record<string, unknown>[] = [];
  const log = createLog({ clock: fixedClock, write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>) });
  cleanups.push(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { db, dir: migrations, file, log, lines };
}

function writeFiles(dir: string, files: Record<string, string>): void {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [name, sql] of Object.entries(files)) writeFileSync(path.join(dir, name), sql);
}

// node:sqlite rows have a null prototype; copy them into plain objects for deepEqual.
function plain<T extends object>(rows: T[]): T[] {
  return rows.map((row) => ({ ...row }));
}

function recorded(db: Db): { name: string; applied_at: string }[] {
  return plain(
    db.prepare('SELECT name, applied_at FROM schema_migrations ORDER BY name').all() as {
      name: string;
      applied_at: string;
    }[],
  );
}

function tableNames(db: Db): string[] {
  return (
    db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[]
  ).map((row) => row.name);
}

describe('migrate', () => {
  test('AC 3: applies pending migrations in name order and records each with its time', async () => {
    const { db, dir, log, lines } = setup({
      '0002-catalog-second.sql': 'INSERT INTO steps (step) VALUES (2);',
      '0001-catalog-first.sql': 'CREATE TABLE steps (step INTEGER NOT NULL) STRICT; INSERT INTO steps (step) VALUES (1);',
      '0010-ops-tenth.sql': 'INSERT INTO steps (step) VALUES (10);',
      'README.txt': 'not a migration',
    });
    const applied = await migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup });
    assert.deepEqual(applied, ['0001-catalog-first.sql', '0002-catalog-second.sql', '0010-ops-tenth.sql']);
    assert.deepEqual(
      (db.prepare('SELECT step FROM steps ORDER BY rowid').all() as { step: number }[]).map((row) => row.step),
      [1, 2, 10],
    );
    assert.deepEqual(recorded(db), [
      { name: '0001-catalog-first.sql', applied_at: '2026-12-01T10:00:00.123Z' },
      { name: '0002-catalog-second.sql', applied_at: '2026-12-01T10:00:00.123Z' },
      { name: '0010-ops-tenth.sql', applied_at: '2026-12-01T10:00:00.123Z' },
    ]);
    assert.deepEqual(
      lines.map((line) => [line.msg, line.name]),
      applied.map((name) => ['migration.applied', name]),
    );
  });

  test('AC 4: running again applies nothing and changes no record', async () => {
    const { db, dir, log, lines } = setup({
      '0001-catalog-first.sql': 'CREATE TABLE steps (step INTEGER NOT NULL) STRICT;',
    });
    await migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup });
    const before = recorded(db);
    lines.length = 0;
    const later: Clock = { now: () => new Date('2027-01-01T00:00:00.000Z'), monotonicMs: () => 0 };
    assert.deepEqual(await migrate(db, { clock: later, log, dir, takeBackup: noBackup }), []);
    assert.deepEqual(recorded(db), before);
    assert.deepEqual(lines, []);
  });

  test('AC 4: only the new migration runs after one is added', async () => {
    const { db, dir, log } = setup({ '0001-catalog-first.sql': 'CREATE TABLE a (x INTEGER) STRICT;' });
    await migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup });
    writeFileSync(path.join(dir, '0002-catalog-second.sql'), 'CREATE TABLE b (x INTEGER) STRICT;');
    assert.deepEqual(await migrate(db, { clock: fixedClock, log, dir, takeBackup: async () => {} }), [
      '0002-catalog-second.sql',
    ]);
  });

  test('AC 5: a failing migration is rolled back alone; earlier ones are kept', async () => {
    const { db, dir, log } = setup({
      '0001-catalog-first.sql': 'CREATE TABLE first (x INTEGER) STRICT;',
      '0002-catalog-broken.sql': 'CREATE TABLE half_done (x INTEGER) STRICT; INSERT INTO no_such_table VALUES (1);',
      '0003-catalog-third.sql': 'CREATE TABLE third (x INTEGER) STRICT;',
    });
    await assert.rejects(migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup }), /no_such_table/);
    assert.deepEqual(
      recorded(db).map((row) => row.name),
      ['0001-catalog-first.sql'],
    );
    assert.deepEqual(tableNames(db), ['first', 'schema_migrations']);
    assert.equal(db.isTransaction, false);
  });

  test('migrate: a misnamed migration file is refused before anything is applied', async () => {
    const misnamed = [
      '0002_catalog_bad.sql',
      '2-catalog-bad.sql',
      '0002-Catalog-bad.sql',
      '0002-catalog.sql',
      '0002-catalog-x.SQL',
      '0002-catalog-x.Sql',
    ];
    for (const bad of misnamed) {
      const { db, dir, log } = setup({
        '0001-catalog-first.sql': 'CREATE TABLE first (x INTEGER) STRICT;',
        [bad]: 'CREATE TABLE second (x INTEGER) STRICT;',
      });
      await assert.rejects(migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup }), /does not match/, bad);
      assert.deepEqual(tableNames(db), [], bad);
    }
  });

  test('migrate: two migration files with one number are refused before anything is applied', async () => {
    const { db, dir, log } = setup({
      '0001-catalog-first.sql': 'CREATE TABLE first (x INTEGER) STRICT;',
      '0001-orders-other.sql': 'CREATE TABLE other (x INTEGER) STRICT;',
    });
    await assert.rejects(migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup }), /share the number 0001/);
    assert.deepEqual(tableNames(db), []);
  });

  test('migrate: a second connection that migrates the same file meanwhile causes no double apply and no error', async () => {
    const { db, dir, file, log } = setup({
      '0001-catalog-first.sql': 'CREATE TABLE steps (step INTEGER NOT NULL) STRICT; INSERT INTO steps VALUES (1);',
    });
    await migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup });
    writeFileSync(path.join(dir, '0002-catalog-second.sql'), 'CREATE TABLE second (x INTEGER) STRICT; INSERT INTO steps VALUES (2);');
    writeFileSync(path.join(dir, '0003-catalog-third.sql'), 'CREATE TABLE third (x INTEGER) STRICT; INSERT INTO steps VALUES (3);');
    const other = openDatabase(file);
    cleanups.push(() => other.close());
    const quiet = createLog({ clock: fixedClock, write: () => {} });

    // After the first connection has read what is recorded (during its
    // backup), the other connection applies both pending migrations.
    let otherApplied: string[] | undefined;
    const applied = await migrate(db, {
      clock: fixedClock,
      log,
      dir,
      takeBackup: async () => {
        otherApplied = await migrate(other, { clock: fixedClock, log: quiet, dir, takeBackup: async () => {} });
      },
    });

    assert.deepEqual(applied, []);
    assert.deepEqual(otherApplied, ['0002-catalog-second.sql', '0003-catalog-third.sql']);
    assert.deepEqual(
      (db.prepare('SELECT step FROM steps ORDER BY rowid').all() as { step: number }[]).map((row) => row.step),
      [1, 2, 3],
    );
    assert.deepEqual(
      recorded(db).map((row) => row.name),
      ['0001-catalog-first.sql', '0002-catalog-second.sql', '0003-catalog-third.sql'],
    );
    assert.equal(db.isTransaction, false);
  });

  test('story 1.3 AC 7: a file that records a migration the code does not know is refused before any backup or change', async () => {
    const { db, dir, log, lines } = setup({ '0001-catalog-first.sql': 'CREATE TABLE first (x INTEGER) STRICT;' });
    await migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup });
    db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(
      '9999-ops-from-the-future.sql',
      '2027-01-01T00:00:00.000Z',
    );
    writeFileSync(path.join(dir, '0002-catalog-second.sql'), 'CREATE TABLE second (x INTEGER) STRICT;');
    lines.length = 0;
    let backups = 0;
    await assert.rejects(
      migrate(db, {
        clock: fixedClock,
        log,
        dir,
        takeBackup: async () => {
          backups += 1;
        },
      }),
      /9999-ops-from-the-future\.sql/,
    );
    assert.equal(backups, 0, 'no backup');
    assert.deepEqual(tableNames(db), ['first', 'schema_migrations'], 'nothing applied');
    assert.deepEqual(
      lines.map((line) => [line.level, line.msg, line.names]),
      [['error', 'migration.unknown', ['9999-ops-from-the-future.sql']]],
    );
  });

  test('story 1.3 AC 6: the backup is taken once, before the first pending migration, on a file that records migrations', async () => {
    const { db, dir, log, lines } = setup({ '0001-catalog-first.sql': 'CREATE TABLE first (x INTEGER) STRICT;' });
    await migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup });
    writeFileSync(path.join(dir, '0002-catalog-second.sql'), 'CREATE TABLE second (x INTEGER) STRICT;');
    writeFileSync(path.join(dir, '0003-catalog-third.sql'), 'CREATE TABLE third (x INTEGER) STRICT;');
    lines.length = 0;
    const seenAtBackup: { recorded: string[]; logs: number }[] = [];
    const applied = await migrate(db, {
      clock: fixedClock,
      log,
      dir,
      takeBackup: async () => {
        seenAtBackup.push({ recorded: recorded(db).map((row) => row.name), logs: lines.length });
      },
    });
    assert.deepEqual(applied, ['0002-catalog-second.sql', '0003-catalog-third.sql']);
    assert.deepEqual(seenAtBackup, [{ recorded: ['0001-catalog-first.sql'], logs: 0 }]);
  });

  test('story 1.3 AC 6: a fresh file and a file with nothing pending never take a backup', async () => {
    const { db, dir, log } = setup({ '0001-catalog-first.sql': 'CREATE TABLE first (x INTEGER) STRICT;' });
    let backups = 0;
    const counting = async (): Promise<void> => {
      backups += 1;
    };
    assert.deepEqual(await migrate(db, { clock: fixedClock, log, dir, takeBackup: counting }), ['0001-catalog-first.sql']);
    assert.deepEqual(await migrate(db, { clock: fixedClock, log, dir, takeBackup: counting }), []);
    assert.equal(backups, 0);
  });

  test('story 1.3 AC 6: when the backup fails, nothing is applied', async () => {
    const { db, dir, log, lines } = setup({ '0001-catalog-first.sql': 'CREATE TABLE first (x INTEGER) STRICT;' });
    await migrate(db, { clock: fixedClock, log, dir, takeBackup: noBackup });
    writeFileSync(path.join(dir, '0002-catalog-second.sql'), 'CREATE TABLE second (x INTEGER) STRICT;');
    lines.length = 0;
    await assert.rejects(
      migrate(db, { clock: fixedClock, log, dir, takeBackup: () => Promise.reject(new Error('backup failed')) }),
      /backup failed/,
    );
    assert.deepEqual(
      recorded(db).map((row) => row.name),
      ['0001-catalog-first.sql'],
    );
    assert.deepEqual(tableNames(db), ['first', 'schema_migrations']);
    assert.ok(!lines.some((line) => line.msg === 'migration.applied'));
  });

  // The categories the migrations insert are checked by the catalog tests and
  // the boot test; only the catalog module holds SQL on catalog tables.
  test('AC 3: the store migrations follow the naming rule and make every table STRICT', async () => {
    const names = readdirSync(defaultMigrationsDir);
    assert.ok(names.length > 0);
    for (const name of names) assert.match(name, /^\d{4}-[a-z0-9]+-[a-z0-9-]+\.sql$/);
    const { db, log } = setup({});
    assert.deepEqual(await migrate(db, { clock: fixedClock, log, takeBackup: noBackup }), [...names].sort());
    const tables = db
      .prepare("SELECT name, strict FROM pragma_table_list WHERE schema = 'main' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string; strict: number }[];
    assert.ok(tables.length >= 4);
    for (const table of tables) assert.equal(table.strict, 1, table.name);
  });
});
