// Request durations per timing label in fixed histogram buckets (AD-23),
// counted in memory and flushed to `request_timings` by the timing job and at
// shutdown. Only this module holds SQL on `request_timings` (AD-4).

import type { Db } from '../db/index.ts';
import { tx } from '../db/index.ts';
import type { Clock } from '../lib/clock.ts';

// The web kernel's route labels; ops never imports web/.
export type TimingLabel = 'shop' | 'checkout' | 'admin' | 'system';

// A bucket counts durations from its edge up to the next one; the last is open.
// 100, 300 and 800 ms are OKR-3's lines.
export const timingBucketEdges: readonly number[] = [0, 25, 50, 100, 200, 300, 500, 800, 1500, 3000, 10000];

const hourMs = 3_600_000;

// The edge of the bucket that counts `ms`.
export function timingBucket(ms: number): number {
  let edge = 0;
  for (const candidate of timingBucketEdges) {
    if (ms >= candidate) edge = candidate;
  }
  return edge;
}

// The upper edge of the bucket starting at `fromMs`; Infinity for the open one.
function bucketEnd(fromMs: number): number {
  return timingBucketEdges.find((edge) => edge > fromMs) ?? Number.POSITIVE_INFINITY;
}

// The start of the UTC hour holding `date`, as stored in `hour_at`.
export function hourStart(date: Date): string {
  return new Date(Math.floor(date.getTime() / hourMs) * hourMs).toISOString();
}

export type RequestTimings = {
  record(label: TimingLabel, ms: number): void;
  // Adds the counts to `request_timings` in one transaction and forgets them
  // once it commits; a throw keeps them for the next flush. Returns the rows written.
  flush(db: Db): number;
  // Durations recorded and not yet flushed.
  pendingCount(): number;
};

type Bucket = { hourAt: string; label: TimingLabel; fromMs: number; count: number };

export function createRequestTimings({ clock }: { clock: Clock }): RequestTimings {
  const buckets = new Map<string, Bucket>();

  return {
    record(label, ms) {
      const hourAt = hourStart(clock.now());
      const fromMs = timingBucket(ms);
      const key = `${hourAt} ${label} ${fromMs}`;
      const bucket = buckets.get(key);
      if (bucket === undefined) buckets.set(key, { hourAt, label, fromMs, count: 1 });
      else bucket.count += 1;
    },
    flush(db) {
      const rows = [...buckets.values()];
      if (rows.length === 0) return 0;
      tx(db, () => {
        const upsert = db.prepare(
          `INSERT INTO request_timings (hour_at, label, from_ms, count) VALUES (?, ?, ?, ?)
           ON CONFLICT (hour_at, label, from_ms) DO UPDATE SET count = count + excluded.count`,
        );
        for (const row of rows) upsert.run(row.hourAt, row.label, row.fromMs, row.count);
      });
      // Synchronous from the read above, so no record() came in between.
      buckets.clear();
      return rows.length;
    },
    pendingCount() {
      let count = 0;
      for (const bucket of buckets.values()) count += bucket.count;
      return count;
    },
  };
}

export type TimingP95 = {
  count: number;
  // The upper edge of the bucket holding the ⌈0.95·count⌉-th duration:
  // 95% of requests took less than this. Infinity for the open last bucket.
  p95BelowMs: number;
};

// The p95 for one label over the records whose hour starts in [from, to);
// undefined when there are none.
export function readTimingP95(db: Db, { label, from, to }: { label: TimingLabel; from: Date; to: Date }): TimingP95 | undefined {
  const rows = db
    .prepare(
      `SELECT from_ms, SUM(count) AS count FROM request_timings
        WHERE label = ? AND hour_at >= ? AND hour_at < ?
        GROUP BY from_ms ORDER BY from_ms`,
    )
    .all(label, from.toISOString(), to.toISOString()) as { from_ms: number; count: number }[];
  const count = rows.reduce((sum, row) => sum + row.count, 0);
  if (count === 0) return undefined;
  const rank = Math.ceil(0.95 * count);
  let seen = 0;
  for (const row of rows) {
    seen += row.count;
    if (seen >= rank) return { count, p95BelowMs: bucketEnd(row.from_ms) };
  }
  return { count, p95BelowMs: Number.POSITIVE_INFINITY };
}
