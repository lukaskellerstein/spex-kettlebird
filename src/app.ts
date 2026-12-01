// The only composition root (AD-4): everything a module needs is passed in here.

import path from 'node:path';
import type { Db } from './db/index.ts';
import type { Clock } from './lib/clock.ts';
import type { Log } from './lib/log.ts';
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
};

// The stylesheets (and, from E03, the one script) served at /static/.
export const staticDir = path.join(import.meta.dirname, 'web', 'static');

export function createApp({ db, log }: AppDeps): App {
  const router = createRouter();
  registerShopRoutes(router, { db });
  registerSystemRoutes(router, { db });
  registerStaticFiles(router, { dir: staticDir });
  const handler = createRequestHandler({
    router,
    log,
    pages: { notFound: notFoundPage, error: errorPage },
  });
  return { router, handler };
}
