// Story 1.3: /health, the per-request timing line, the timing records in the
// data file, and the job runner inside the app.

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { seedDevCatalog } from '../../src/catalog/index.ts';
import { hourStart, readTimingP95, timingBucketEdges } from '../../src/ops/index.ts';
import type { LogEntry, TestApp } from '../harness.ts';
import { insertTestProduct, startTestApp } from '../harness.ts';

const apps: TestApp[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

async function start(options: Parameters<typeof startTestApp>[0] = {}): Promise<TestApp> {
  const app = await startTestApp(options);
  apps.push(app);
  return app;
}

// The timing line is written once the response is done; wait for it.
async function requestLines(app: TestApp, count: number): Promise<LogEntry[]> {
  const deadline = performance.now() + 5000;
  for (;;) {
    const lines = app.logs.filter((entry) => entry.msg === 'request');
    if (lines.length >= count || performance.now() > deadline) return lines;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const dayMs = 24 * 3_600_000;

type TimingRow = { hour_at: string; label: string; from_ms: number; count: number };

function timingRows(app: TestApp, label: string): TimingRow[] {
  return (
    app.db.prepare('SELECT hour_at, label, from_ms, count FROM request_timings WHERE label = ? ORDER BY hour_at, from_ms').all(label) as TimingRow[]
  ).map((row) => ({ ...row }));
}

describe('E01 health and timing', () => {
  test('story 1.3 AC 1: GET /health answers 200 with the plain text ok and nothing else', async () => {
    const app = await start();
    const res = await app.get('/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(await res.text(), 'ok');

    const head = await app.get('/health', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-length'), '2');
    assert.equal(await head.text(), '');
  });

  test('story 1.3 AC 1: when the data file cannot answer a query, /health answers 503', async () => {
    const app = await start();
    app.db.close();
    const res = await app.get('/health');
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(await res.text(), 'unavailable');
  });

  test('story 1.3 AC 2: a product page with a query string logs one line with the route pattern, never the path or the query', async () => {
    const app = await start();
    const { slug } = insertTestProduct(app.db, { kind: 'green', name: 'Sencha', stock: 3 });
    const res = await app.get(`/product/${slug}?utm=x`);
    assert.equal(res.status, 200);
    await res.text();
    const lines = await requestLines(app, 1);
    assert.equal(lines.length, 1);
    const [line] = lines;
    assert.deepEqual(Object.keys(line ?? {}).sort(), ['label', 'level', 'method', 'ms', 'msg', 'route', 'status', 'time']);
    assert.equal(line?.level, 'info');
    assert.match(String(line?.time), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.equal(line?.method, 'GET');
    assert.equal(line?.route, '/product/:slug');
    assert.equal(line?.status, 200);
    assert.equal(line?.label, 'shop');
    assert.ok(typeof line?.ms === 'number' && line.ms >= 0 && Number.isInteger(line.ms * 10), String(line?.ms));
    const all = JSON.stringify(app.logs);
    assert.ok(!all.includes(slug), 'the slug is in no log line');
    assert.ok(!all.includes('utm'), 'the query is in no log line');
  });

  test('story 1.3 AC 2: /health, photos and static files are labelled system; unmatched requests log a fixed pattern', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const photo = (app.db.prepare('SELECT id, sha256 FROM photos ORDER BY id LIMIT 1').get() as { id: number; sha256: string } | undefined) ?? assert.fail('a photo');
    const photoPath = `/photos/${photo.id}-${photo.sha256.slice(0, 8)}.png`;
    const requests: [string, RequestInit | undefined, number][] = [
      ['/health', undefined, 200],
      [photoPath, undefined, 200],
      ['/static/shop.css', undefined, 200],
      ['/no/such/secret-path?token=hush', undefined, 404],
      ['/', { method: 'DELETE', headers: { 'sec-fetch-site': 'same-origin' } }, 405],
      ['/', { method: 'POST' }, 403],
    ];
    for (const [path, init, status] of requests) {
      const res = await app.get(path, init);
      assert.equal(res.status, status, path);
      await res.arrayBuffer();
    }
    // A foreign Host is refused before routing, even on a shop route.
    const misdirected = await app.request({ path: '/product/secret-slug', headers: { Host: 'evil.example' } });
    assert.equal(misdirected.status, 421);
    const lines = await requestLines(app, requests.length + 1);
    assert.deepEqual(
      lines.map((line) => [line.method, line.route, line.status, line.label]),
      [
        ['GET', '/health', 200, 'system'],
        ['GET', '/photos/:file', 200, 'system'],
        ['GET', '/static/:name', 200, 'system'],
        ['GET', '(none)', 404, 'system'],
        ['DELETE', '(none)', 405, 'system'],
        ['POST', '(none)', 403, 'system'],
        ['GET', '(none)', 421, 'system'],
      ],
    );
    const all = JSON.stringify(app.logs);
    for (const leak of ['secret-path', 'hush', 'secret-slug', 'evil.example', photo.sha256.slice(0, 8)]) assert.ok(!all.includes(leak), leak);
  });

  test('story 1.3 AC 3: after 200 shop requests and the timing job, the data file holds 200 shop counts in fixed hourly buckets, and the week’s p95 is 300 ms or less', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const slugs = (app.db.prepare('SELECT slug FROM products WHERE hidden = 0 ORDER BY id').all() as { slug: string }[]).map(
      (row) => row.slug,
    );
    assert.ok(slugs.length > 0);

    // A Wednesday noon (UTC), so the hour and the week are the same whenever this runs.
    const now = app.clock.now();
    const wednesday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + ((3 - now.getUTCDay() + 7) % 7 || 7) * dayMs + 12 * 3_600_000;
    app.clock.advance(wednesday - now.getTime());
    const monday = new Date(wednesday - 2 * dayMs - 12 * 3_600_000);
    const week = { label: 'shop' as const, from: monday, to: new Date(monday.getTime() + 7 * dayMs) };

    for (let i = 0; i < 100; i += 1) {
      for (const path of ['/', `/product/${slugs[i % slugs.length] ?? ''}`]) {
        const res = await app.get(path);
        assert.equal(res.status, 200, path);
        await res.text();
      }
    }
    assert.equal((await requestLines(app, 200)).filter((line) => line.label === 'shop').length, 200);
    assert.deepEqual(timingRows(app, 'shop'), [], 'nothing written before the job runs');

    app.clock.advance(3_600_000);
    await app.jobs.tick();

    const rows = timingRows(app, 'shop');
    assert.equal(
      rows.reduce((sum, row) => sum + row.count, 0),
      200,
    );
    for (const row of rows) {
      assert.ok(timingBucketEdges.includes(row.from_ms), `bucket edge ${row.from_ms}`);
      assert.equal(row.hour_at, hourStart(new Date(wednesday)), 'the hour the requests came in');
      assert.match(row.hour_at, /^\d{4}-\d\d-\d\dT\d\d:00:00\.000Z$/);
    }
    for (const edge of [100, 300, 800]) assert.ok(timingBucketEdges.includes(edge), String(edge));

    const p95 = readTimingP95(app.db, week);
    assert.ok(p95);
    assert.equal(p95.count, 200);
    assert.ok(p95.p95BelowMs <= 300, `p95 below ${p95.p95BelowMs} ms (OKR-3 Good band)`);

    // A record from 8 days earlier belongs to another week.
    const moved = rows[0] ?? assert.fail('a row');
    app.db
      .prepare('UPDATE request_timings SET hour_at = ? WHERE hour_at = ? AND label = ? AND from_ms = ?')
      .run(new Date(Date.parse(moved.hour_at) - 8 * dayMs).toISOString(), moved.hour_at, 'shop', moved.from_ms);
    // With every request in one bucket, nothing is left in the week.
    assert.equal(readTimingP95(app.db, week)?.count ?? 0, 200 - moved.count);
  });

  test('story 1.3 AC 5: the timing flush job fails on a closed data file with an error code and no message, then runs again at its next turn', async () => {
    const app = await start();
    await (await app.get('/')).text();
    await requestLines(app, 1);
    app.db.close();
    await (await app.get('/health')).text();
    await requestLines(app, 2);

    app.clock.advance(3_600_000);
    await app.jobs.tick();
    const first = app.logs.filter((entry) => entry.msg === 'job.failed');
    assert.deepEqual(
      first.map((entry) => ({ level: entry.level, job: entry.job, code: entry.code })),
      [{ level: 'error', job: 'timing.flush', code: 'ERR_INVALID_STATE' }],
    );
    assert.deepEqual(Object.keys(first[0] ?? {}).sort(), ['code', 'job', 'level', 'msg', 'time']);
    assert.doesNotMatch(JSON.stringify(app.logs), /database is not open/);

    // Not before its next turn.
    app.clock.advance(3_599_000);
    await app.jobs.tick();
    assert.equal(app.logs.filter((entry) => entry.msg === 'job.failed').length, 1);
    app.clock.advance(1000);
    await app.jobs.tick();
    assert.equal(app.logs.filter((entry) => entry.msg === 'job.failed').length, 2, 'it ran again');
  });

  test('story 1.3 AC 3: flushTiming writes what was counted, and a later flush adds to it', async () => {
    const app = await start();
    for (let i = 0; i < 3; i += 1) await (await app.get('/')).text();
    await requestLines(app, 3);
    assert.equal(app.flushTiming(), 1);
    await (await app.get('/')).text();
    await requestLines(app, 4);
    app.flushTiming();
    assert.equal(
      timingRows(app, 'shop').reduce((sum, row) => sum + row.count, 0),
      4,
    );
  });
});
