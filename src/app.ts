// The only composition root (AD-4): everything a module needs is passed in here.

import path from 'node:path';
import type { Db } from './db/index.ts';
import type { Clock } from './lib/clock.ts';
import type { Log } from './lib/log.ts';
import type { JobRunner } from './ops/index.ts';
import { createJobRunner, createRequestTimings } from './ops/index.ts';
import type { Settings } from './settings.ts';
import type { RequestListener, Router } from './web/kernel/index.ts';
import { createRequestHandler, createRouter, registerStaticFiles } from './web/kernel/index.ts';
import { errorPage, notFoundPage, registerShopRoutes } from './web/shop/index.ts';
import { registerSystemRoutes } from './web/system/index.ts';

export type AppDeps = {
  db: Db;
  clock: Clock;
  log: Log;
  settings: Settings;
};

export type App = {
  router: Router;
  handler: RequestListener;
  // Registered here; main.ts starts them once the store listens (AD-15).
  jobs: JobRunner;
  // Writes the request timing counted so far to the data file (AD-23); main.ts
  // calls it at shutdown. Returns the rows written.
  flushTiming: () => number;
};

// The stylesheets (and, from E03, the one script) served at /static/.
export const staticDir = path.join(import.meta.dirname, 'web', 'static');

// AD-15: the timing flush runs hourly, and once more at shutdown.
export const timingFlushEveryMs = 3_600_000;

export function createApp({ db, clock, log, settings }: AppDeps): App {
  const timings = createRequestTimings({ clock });
  const flushTiming = (): number => timings.flush(db);
  const jobs = createJobRunner({ clock, log });
  jobs.add({ name: 'timing.flush', everyMs: timingFlushEveryMs, run: flushTiming });

  const router = createRouter();
  registerShopRoutes(router, { db });
  registerSystemRoutes(router, { db });
  registerStaticFiles(router, { dir: staticDir });
  const handler = createRequestHandler({
    router,
    log,
    clock,
    pages: { notFound: notFoundPage, error: errorPage },
    publicOrigin: settings.publicOrigin,
    trustProxy: settings.trustProxy,
    recordTiming: timings.record,
  });
  return { router, handler, jobs, flushTiming };
}
