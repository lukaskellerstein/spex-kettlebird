// Background work on timers inside the one process (AD-15). The runner knows
// nothing of the jobs it runs: it imports only src/lib/.

import type { Clock } from '../lib/clock.ts';
import type { Log, LogFields } from '../lib/log.ts';
import { errorCodeFields } from '../lib/log.ts';

export type Job = {
  // A dotted name for the logs, for example `timing.flush`.
  name: string;
  everyMs: number;
  run: () => unknown;
};

export type JobRunner = {
  // Registers a job; only before start().
  add(job: Job): void;
  // Sets each job's first turn at now + everyMs and starts the timer.
  start(): void;
  // Starts every job whose turn has come and that is not still running.
  // Settles when the runs it started have settled.
  tick(): Promise<void>;
  // Stops the timer, then waits for the jobs still running.
  stop(): Promise<void>;
};

export type CreateJobRunnerOptions = {
  clock: Clock;
  log: Log;
  // How often the timer looks at the clock.
  tickMs?: number;
};

type JobState = Job & { nextAt: number | undefined; running: Promise<void> | undefined };

// What a failure says: the error's string `code`, else its name, plus
// node:sqlite's `errcode`/`errstr`; never the message or stack, which can repeat
// what an adapter was sent.
function failureFields(error: unknown): LogFields {
  const fields = errorCodeFields(error);
  if (fields.code === null) fields.code = error instanceof Error ? error.name : typeof error;
  return fields;
}

export function createJobRunner({ clock, log, tickMs = 1000 }: CreateJobRunnerOptions): JobRunner {
  const jobs: JobState[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;
  let started = false;
  let stopped = false;

  function runOnce(job: JobState): Promise<void> {
    const run = (async () => {
      try {
        await job.run();
      } catch (error) {
        log.error('job.failed', { job: job.name, ...failureFields(error) });
      }
    })().finally(() => {
      job.running = undefined;
    });
    job.running = run;
    return run;
  }

  function tick(): Promise<void> {
    if (!started || stopped) return Promise.resolve();
    const now = clock.now().getTime();
    const runs: Promise<void>[] = [];
    for (const job of jobs) {
      if (job.nextAt === undefined || now < job.nextAt) continue;
      // Turns missed while the clock jumped are skipped, not caught up.
      job.nextAt += (Math.floor((now - job.nextAt) / job.everyMs) + 1) * job.everyMs;
      // A job still running at its next turn is not started a second time.
      if (job.running !== undefined) continue;
      runs.push(runOnce(job));
    }
    return Promise.all(runs).then(() => undefined);
  }

  return {
    add(job) {
      if (started) throw new Error(`job added after start: ${job.name}`);
      if (!Number.isSafeInteger(job.everyMs) || job.everyMs <= 0) {
        throw new Error(`job everyMs must be a positive integer: ${job.name}`);
      }
      if (jobs.some((other) => other.name === job.name)) throw new Error(`job added twice: ${job.name}`);
      jobs.push({ ...job, nextAt: undefined, running: undefined });
    },
    start() {
      if (started) throw new Error('job runner already started');
      started = true;
      const now = clock.now().getTime();
      for (const job of jobs) job.nextAt = now + job.everyMs;
      timer = setInterval(() => void tick(), tickMs);
      // The timer alone never keeps the process alive.
      timer.unref();
    },
    tick,
    async stop() {
      stopped = true;
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      await Promise.all(jobs.map((job) => job.running));
    },
  };
}
