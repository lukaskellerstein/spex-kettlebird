import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { serveStatic } from '@hono/node-server/serve-static';
import type { DatabaseSync } from 'node:sqlite';
import { countPieces } from './basket.ts';
import { basketMiddleware, registerBasketRoutes } from './basket-routes.ts';
import type { AppEnv } from './basket-routes.ts';
import { groupCatalog } from './catalog.ts';
import { catalogPage } from './views/catalog-page.ts';
import { notFoundPage } from './views/not-found-page.ts';

export interface AppDeps {
  db: DatabaseSync;
  photosDir: string;
  publicDir: string;
}

export function createApp({ db, photosDir, publicDir }: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Every request gets the visitor's basket, cleaned against the database.
  app.use('*', basketMiddleware(db));
  // A form from another website gets 403, so it cannot change the basket.
  app.use('*', csrf());

  app.get('/', (c) => c.html(catalogPage(groupCatalog([...c.get('products').values()]), c.get('basket'))));
  registerBasketRoutes(app);
  app.get('/styles.css', serveStatic({ root: publicDir }));
  // Photos are read from disk on every request, so an owner can swap a file
  // without a restart. `no-cache` makes the browser ask again on a reload,
  // so a swapped photo shows at once.
  // The header is set before serveStatic builds its response; its onFound
  // hook runs too late for that.
  app.use('/photos/*', async (c, next) => {
    c.header('Cache-Control', 'no-cache');
    await next();
  });
  app.get('/photos/*', serveStatic({ root: photosDir, rewriteRequestPath: (path) => path.replace(/^\/photos/, '') }));
  app.notFound((c) => c.html(notFoundPage(countPieces(c.get('basket'))), 404));

  return app;
}
