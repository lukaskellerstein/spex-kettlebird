import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { TestClock } from '../../test/harness.ts';
import { createTestClock } from '../../test/harness.ts';
import type { LogFields } from '../lib/log.ts';
import { createLog } from '../lib/log.ts';
import type { JobRunner } from './index.ts';
import { createJobRunner } from './index.ts';

function runner(tickMs = 60_000): { clock: TestClock; lines: LogFields[]; jobs: JobRunner } {
  const clock = createTestClock({ frozenAt: '2026-12-01T10:00:00.000Z' });
  const lines: LogFields[] = [];
  const log = createLog({ clock, write: (line) => lines.push(JSON.parse(line) as LogFields) });
  // A long tickMs keeps the real timer out of the way; the tests call tick().
  return { clock, lines, jobs: createJobRunner({ clock, log, tickMs }) };
}

// A promise and the function that settles it.
function gate(): { promise: Promise<void>; open: () => void } {
  let open = (): void => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

describe('job runner', () => {
  test('story 1.3 AC 5: a job first runs one interval after start, then once per turn', async () => {
    const { clock, jobs } = runner();
    let runs = 0;
    jobs.add({ name: 'test.count', everyMs: 1000, run: () => (runs += 1) });
    jobs.start();
    try {
      await jobs.tick();
      clock.advance(999);
      await jobs.tick();
      assert.equal(runs, 0, 'not before its turn');
      clock.advance(1);
      await jobs.tick();
      await jobs.tick();
      assert.equal(runs, 1, 'once at its turn, however often the runner ticks');
      clock.advance(1000);
      await jobs.tick();
      assert.equal(runs, 2);
      // Turns missed while the clock jumped are skipped, not caught up.
      clock.advance(5500);
      await jobs.tick();
      assert.equal(runs, 3);
      clock.advance(499);
      await jobs.tick();
      assert.equal(runs, 3);
      clock.advance(1);
      await jobs.tick();
      assert.equal(runs, 4);
    } finally {
      await jobs.stop();
    }
  });

  test('story 1.3 AC 5: a job still running when its next turn comes is not started a second time', async () => {
    const { clock, jobs } = runner();
    let starts = 0;
    let finishes = 0;
    let current = gate();
    jobs.add({
      name: 'test.slow',
      everyMs: 1000,
      run: async () => {
        starts += 1;
        await current.promise;
        finishes += 1;
      },
    });
    jobs.start();
    try {
      clock.advance(1000);
      const first = jobs.tick();
      assert.equal(starts, 1);
      clock.advance(1000);
      await jobs.tick();
      clock.advance(1000);
      await jobs.tick();
      assert.equal(starts, 1, 'no overlap while the first run is still going');
      current.open();
      await first;
      assert.equal(finishes, 1);
      current = gate();
      clock.advance(1000);
      const second = jobs.tick();
      assert.equal(starts, 2, 'the next turn after it finished runs it again');
      current.open();
      await second;
    } finally {
      await jobs.stop();
    }
  });

  test('story 1.3 AC 5: a job that throws logs job.failed with its error code, never the message, and runs again at its next turn', async () => {
    const { clock, jobs, lines } = runner();
    let runs = 0;
    jobs.add({
      name: 'test.sync-throw',
      everyMs: 1000,
      run: () => {
        runs += 1;
        throw Object.assign(new Error('adapter said: secret@example.com /var/data/file'), { code: 'ERR_ADAPTER', errcode: 14, errstr: 'unable to open database file' });
      },
    });
    jobs.add({
      name: 'test.async-reject',
      everyMs: 1000,
      run: async () => {
        await Promise.resolve();
        throw new TypeError('secret detail');
      },
    });
    jobs.start();
    try {
      clock.advance(1000);
      await jobs.tick();
      clock.advance(1000);
      await jobs.tick();
      assert.equal(runs, 2, 'it runs again at its next turn');
      const failures = lines.filter((line) => line.msg === 'job.failed');
      assert.deepEqual(
        failures.map(({ level, job, code, errcode, errstr }) => ({ level, job, code, errcode, errstr })),
        [
          { level: 'error', job: 'test.sync-throw', code: 'ERR_ADAPTER', errcode: 14, errstr: 'unable to open database file' },
          { level: 'error', job: 'test.async-reject', code: 'TypeError', errcode: undefined, errstr: undefined },
          { level: 'error', job: 'test.sync-throw', code: 'ERR_ADAPTER', errcode: 14, errstr: 'unable to open database file' },
          { level: 'error', job: 'test.async-reject', code: 'TypeError', errcode: undefined, errstr: undefined },
        ],
      );
      const text = JSON.stringify(lines);
      assert.doesNotMatch(text, /secret|example\.com|\/var\/data/, 'no message, no stack');
      assert.doesNotMatch(text, /"(message|stack)"/);
    } finally {
      await jobs.stop();
    }
  });

  test('story 1.3 AC 5: stop() waits for a running job, and nothing starts afterwards', async () => {
    const { clock, jobs } = runner();
    const running = gate();
    let finished = false;
    let starts = 0;
    jobs.add({
      name: 'test.slow',
      everyMs: 1000,
      run: async () => {
        starts += 1;
        await running.promise;
        finished = true;
      },
    });
    jobs.start();
    clock.advance(1000);
    void jobs.tick();
    let stopped = false;
    const stopping = jobs.stop().then(() => {
      stopped = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(stopped, false, 'stop waits for the running job');
    running.open();
    await stopping;
    assert.equal(finished, true);
    clock.advance(5000);
    await jobs.tick();
    assert.equal(starts, 1);
  });

  test('ops: the timer ticks on its own', async () => {
    const { clock, jobs } = runner(5);
    const ran = gate();
    jobs.add({ name: 'test.timer', everyMs: 1000, run: () => ran.open() });
    jobs.start();
    try {
      clock.advance(1000);
      await ran.promise;
    } finally {
      await jobs.stop();
    }
  });

  test('ops: jobs are added before start, once each, with a positive interval', () => {
    const { jobs } = runner();
    jobs.add({ name: 'test.a', everyMs: 1000, run: () => {} });
    assert.throws(() => jobs.add({ name: 'test.a', everyMs: 1000, run: () => {} }), /added twice/);
    for (const everyMs of [0, -1, 1.5, Number.NaN]) {
      assert.throws(() => jobs.add({ name: `test.b${everyMs}`, everyMs, run: () => {} }), /positive integer/);
    }
    jobs.start();
    assert.throws(() => jobs.add({ name: 'test.c', everyMs: 1000, run: () => {} }), /after start/);
    assert.throws(() => jobs.start(), /already started/);
    return jobs.stop();
  });
});
