// The web app: routes, security headers, and error pages
// (contracts/http-routes.md, research R4, R15; 002 contracts/http-routes.md).
// No cookies, no forms.
import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { buildStorePage } from '../catalog/page-model.ts';
import type { CatalogStore } from '../db/catalog-store.ts';
import { pageReadError } from '../messages.ts';
import { basketRoutes } from './basket-routes.ts';
import { renderClosedPage } from './pages/closed-page.ts';
import { renderNotFoundPage } from './pages/not-found-page.ts';
import { renderStorePage } from './pages/store-page.ts';
import { photoHandler } from './photo-route.ts';

/** The store's own files. Nothing outside this folder is served. */
const PUBLIC_DIR = fileURLToPath(new URL('../../public', import.meta.url));

/** The exact Content-Type of contracts/http-routes.md. Hono's default writes "UTF-8". */
const HTML_TYPE = { 'Content-Type': 'text/html; charset=utf-8' };

export function createApp({ store }: { store: CatalogStore }): Hono {
  const app = new Hono();

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        // 002 research B11: the store's own script and fetch only, and no forms.
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        imgSrc: ["'self'"],
        styleSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
      referrerPolicy: 'no-referrer',
    }),
  );

  app.get('/', async (c) => {
    const page = await renderStorePage(buildStorePage(store.listProducts()));
    // The page always shows the current stock.
    return c.html(page, 200, { ...HTML_TYPE, 'Cache-Control': 'no-cache' });
  });

  app.get('/photos/:id', photoHandler(store));

  app.use('/static/*', async (c, next) => {
    await next();
    if (c.res.status === 200) c.res.headers.set('Cache-Control', 'public, max-age=300');
  });
  app.use(
    '/static/*',
    serveStatic({
      root: PUBLIC_DIR,
      rewriteRequestPath: (path) => path.replace(/^\/static/, ''),
    }),
  );

  app.route('/', basketRoutes({ store }));

  app.notFound(async (c) => c.html(await renderNotFoundPage(), 404, HTML_TYPE));

  // The visitor never sees error text. The details go to the Terminal window (FR-016).
  app.onError(async (error, c) => {
    console.error(pageReadError());
    console.error(error);
    return c.html(await renderClosedPage(), 503, HTML_TYPE);
  });

  return app;
}
