// The only composition root (AD-4): everything a module needs is passed in here.

import type { Db } from './db/index.ts';
import type { Clock } from './lib/clock.ts';
import type { Log } from './lib/log.ts';
import type { Settings } from './settings.ts';
import type { RequestListener, Router } from './web/kernel/index.ts';
import { createRequestHandler, createRouter } from './web/kernel/index.ts';
import { errorPage, notFoundPage, registerShopRoutes } from './web/shop/index.ts';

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

export function createApp({ db, log }: AppDeps): App {
  const router = createRouter();
  registerShopRoutes(router, { db });
  const handler = createRequestHandler({
    router,
    log,
    pages: { notFound: notFoundPage, error: errorPage },
  });
  return { router, handler };
}
