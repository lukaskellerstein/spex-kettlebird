import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createTestClock } from '../../test/harness.ts';
import type { Db } from '../db/index.ts';
import { migrate, openDatabase } from '../db/index.ts';
import { createLog } from '../lib/log.ts';
import { createRequestTimings, hourStart, readTimingP95, timingBucket, timingBucketEdges } from './index.ts';

async function migratedDb(): Promise<Db> {
  const db = openDatabase(':memory:');
  const clock = createTestClock();
  await migrate(db, {
    clock,
    log: createLog({ clock, write: () => {} }),
    takeBackup: () => Promise.reject(new Error('a fresh file takes no backup')),
  });
  return db;
}

type Row = { hour_at: string; label: string; from_ms: number; count: number };

function rows(db: Db): Row[] {
  return (db.prepare('SELECT hour_at, label, from_ms, count FROM request_timings ORDER BY hour_at, label, from_ms').all() as Row[]).map(
    (row) => ({ ...row }),
  );
}

describe('request timing', () => {
  test('story 1.3 AC 3: the bucket edges include 100, 300 and 800 ms', () => {
    for (const edge of [0, 100, 300, 800]) assert.ok(timingBucketEdges.includes(edge), String(edge));
    assert.deepEqual([...timingBucketEdges].sort((a, b) => a - b), [...timingBucketEdges], 'ascending');
  });

  test('ops: a duration counts in the bucket from its edge up to the next', () => {
    const cases: [number, number][] = [
      [0, 0],
      [0.4, 0],
      [24.99, 0],
      [25, 25],
      [99.9, 50],
      [100, 100],
      [299.9, 200],
      [300, 300],
      [799.99, 500],
      [800, 800],
      [1499, 800],
      [9999.9, 3000],
      [10000, 10000],
      [600000, 10000],
      [-1, 0],
      [Number.NaN, 0],
    ];
    for (const [ms, edge] of cases) assert.equal(timingBucket(ms), edge, String(ms));
  });

  test('ops: hourStart is the UTC hour, in the stored form', () => {
    assert.equal(hourStart(new Date('2026-12-01T10:59:59.999Z')), '2026-12-01T10:00:00.000Z');
    assert.equal(hourStart(new Date('2026-12-01T11:00:00.000Z')), '2026-12-01T11:00:00.000Z');
  });

  test('ops: flush adds the counts per hour, label and bucket, then forgets them', async () => {
    const db = await migratedDb();
    const clock = createTestClock({ frozenAt: '2026-12-01T10:15:00.000Z' });
    const timings = createRequestTimings({ clock });
    assert.equal(timings.flush(db), 0, 'nothing to write');
    timings.record('shop', 3);
    timings.record('shop', 12);
    timings.record('shop', 150);
    timings.record('system', 0.2);
    clock.advance(3_600_000);
    timings.record('shop', 4);
    assert.equal(timings.pendingCount(), 5);
    assert.equal(timings.flush(db), 4);
    assert.equal(timings.pendingCount(), 0);
    assert.deepEqual(rows(db), [
      { hour_at: '2026-12-01T10:00:00.000Z', label: 'shop', from_ms: 0, count: 2 },
      { hour_at: '2026-12-01T10:00:00.000Z', label: 'shop', from_ms: 100, count: 1 },
      { hour_at: '2026-12-01T10:00:00.000Z', label: 'system', from_ms: 0, count: 1 },
      { hour_at: '2026-12-01T11:00:00.000Z', label: 'shop', from_ms: 0, count: 1 },
    ]);
    timings.record('shop', 5);
    assert.equal(timings.flush(db), 1);
    assert.equal(rows(db).find((row) => row.hour_at === '2026-12-01T11:00:00.000Z')?.count, 2, 'added to the stored count');
    assert.equal(timings.flush(db), 0);
    db.close();
  });

  test('ops: a failed flush keeps the counts for the next one', async () => {
    const db = await migratedDb();
    const clock = createTestClock({ frozenAt: '2026-12-01T10:15:00.000Z' });
    const timings = createRequestTimings({ clock });
    timings.record('shop', 3);
    timings.record('admin', 400);
    db.exec('ALTER TABLE request_timings RENAME TO request_timings_away');
    assert.throws(() => timings.flush(db), /no such table/);
    assert.equal(db.isTransaction, false);
    assert.equal(timings.pendingCount(), 2);
    db.exec('ALTER TABLE request_timings_away RENAME TO request_timings');
    assert.equal(timings.flush(db), 2);
    assert.deepEqual(
      rows(db).map((row) => [row.label, row.from_ms, row.count]),
      [
        ['admin', 300, 1],
        ['shop', 0, 1],
      ],
    );
    db.close();
  });

  test('ops: the table refuses rows that break its rules', async () => {
    const db = await migratedDb();
    const insert = db.prepare('INSERT INTO request_timings (hour_at, label, from_ms, count) VALUES (?, ?, ?, ?)');
    for (const row of [
      ['2026-12-01T10:15:00.000Z', 'shop', 0, 1],
      ['2026-12-01 10:00:00', 'shop', 0, 1],
      ['2026-12-01T10:00:00.000Z', 'basket', 0, 1],
      ['2026-12-01T10:00:00.000Z', 'shop', -1, 1],
      ['2026-12-01T10:00:00.000Z', 'shop', 0, 0],
      ['2026-12-01T10:00:00.000Z', 'shop', 'zero', 1],
    ] as const) {
      assert.throws(() => insert.run(...row), /constraint|cannot store/i, JSON.stringify(row));
    }
    db.close();
  });

  test('story 1.3 AC 3: the p95 is the upper edge of the bucket holding the ⌈0.95·n⌉-th duration, over the hours in [from, to)', async () => {
    const db = await migratedDb();
    const insert = db.prepare('INSERT INTO request_timings (hour_at, label, from_ms, count) VALUES (?, ?, ?, ?)');
    const from = new Date('2026-11-30T00:00:00.000Z');
    const to = new Date('2026-12-07T00:00:00.000Z');
    assert.equal(readTimingP95(db, { label: 'shop', from, to }), undefined, 'no rows');

    insert.run('2026-11-30T00:00:00.000Z', 'shop', 0, 50);
    insert.run('2026-12-03T12:00:00.000Z', 'shop', 0, 40);
    insert.run('2026-12-03T12:00:00.000Z', 'shop', 100, 5);
    insert.run('2026-12-03T13:00:00.000Z', 'shop', 200, 5);
    // Outside the week, and another label: not counted.
    insert.run('2026-11-29T23:00:00.000Z', 'shop', 10000, 500);
    insert.run('2026-12-07T00:00:00.000Z', 'shop', 10000, 500);
    insert.run('2026-12-03T12:00:00.000Z', 'checkout', 3000, 500);
    // n = 100, the 95th duration is the last in the 100 ms bucket: below 200 ms.
    assert.deepEqual(readTimingP95(db, { label: 'shop', from, to }), { count: 100, p95BelowMs: 200 });

    insert.run('2026-12-04T00:00:00.000Z', 'shop', 200, 1);
    // n = 101, ⌈95.95⌉ = 96: the 200 ms bucket, below 300 ms.
    assert.deepEqual(readTimingP95(db, { label: 'shop', from, to }), { count: 101, p95BelowMs: 300 });
    assert.deepEqual(readTimingP95(db, { label: 'checkout', from, to }), { count: 500, p95BelowMs: 10000 });
    insert.run('2026-12-04T00:00:00.000Z', 'admin', 10000, 1);
    assert.deepEqual(readTimingP95(db, { label: 'admin', from, to }), { count: 1, p95BelowMs: Number.POSITIVE_INFINITY });
    db.close();
  });
});
