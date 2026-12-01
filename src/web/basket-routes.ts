// The basket routes (002 contracts/http-routes.md, research B3, B4).
// The routes only read the product table. They store no basket and set no cookie.
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { type AddResult, addToBasket, checkBasket, toStoredLines } from '../basket/basket.ts';
import { parseAddBody, parseBasketBody } from '../basket/parse-basket.ts';
import type { Product } from '../catalog/product.ts';
import type { CatalogStore } from '../db/catalog-store.ts';
import {
  inBasket,
  noLongerInStore,
  noMoreInStock,
  outOfStock,
  pageReadError,
} from '../messages.ts';
import { renderBasketArea, renderBasketPage } from './pages/basket-page.ts';

/** The exact Content-Type of contracts/http-routes.md. */
const HTML_TYPE = { 'Content-Type': 'text/html; charset=utf-8' };

/** A basket of 100 lines with long names is about 8 KB (research B4). */
const MAX_BODY = 16 * 1024;

const NO_STORE = { 'Cache-Control': 'no-store' };

function badRequest(c: Context, status: 400 | 413 | 415): Response {
  return c.json({ error: 'bad-request' }, status, NO_STORE);
}

/**
 * The shared frame of the JSON routes: type, JSON, input checks, and a store
 * that cannot read. `parse` gives the checked input, or undefined for a bad
 * body. `answer` gets the input and the products of now.
 */
function jsonRoute<T>(
  store: CatalogStore,
  parse: (body: unknown) => T | undefined,
  answer: (c: Context, input: T, products: Product[]) => Response | Promise<Response>,
) {
  return async (c: Context): Promise<Response> => {
    const type = c.req.header('Content-Type') ?? '';
    if (type.split(';')[0]?.trim().toLowerCase() !== 'application/json') return badRequest(c, 415);
    let body: unknown;
    try {
      body = JSON.parse(await c.req.text());
    } catch {
      return badRequest(c, 400);
    }
    const input = parse(body);
    if (input === undefined) return badRequest(c, 400);
    let products: Product[];
    try {
      products = store.listProducts();
    } catch (error) {
      // The visitor never sees error text. The details go to the Terminal window.
      console.error(pageReadError());
      console.error(error);
      return c.json({ error: 'closed' }, 503, NO_STORE);
    }
    return answer(c, input, products);
  };
}

export function basketRoutes({ store }: { store: CatalogStore }): Hono {
  const routes = new Hono();

  routes.use('/basket/*', bodyLimit({ maxSize: MAX_BODY, onError: (c) => badRequest(c, 413) }));

  routes.post(
    '/basket/add',
    jsonRoute(
      store,
      (body) => {
        const parsed = parseAddBody(body);
        return parsed.ok ? parsed : undefined;
      },
      (c, { lines, productId }, products) => {
        const added = addToBasket(lines, productId, products);
        return c.json(
          { result: added.result, lines: added.lines, count: added.count, note: addNote(added) },
          200,
          NO_STORE,
        );
      },
    ),
  );

  // The page frame only. It reads no products, so it shows even when the data
  // cannot be read: the script then shows the closed text.
  routes.get('/basket', async (c) =>
    c.html(await renderBasketPage(), 200, { ...HTML_TYPE, 'Cache-Control': 'no-cache' }),
  );

  routes.post(
    '/basket/view',
    jsonRoute(
      store,
      (body) => {
        const parsed = parseBasketBody(body);
        return parsed.ok ? parsed : undefined;
      },
      async (c, { lines }, products) => {
        const view = checkBasket(lines, products);
        return c.json(
          {
            lines: toStoredLines(view),
            count: view.count,
            html: String(await renderBasketArea(view)),
          },
          200,
          NO_STORE,
        );
      },
    ),
  );

  return routes;
}

/** The note under the button (contracts/basket-ui.md → Texts). */
function addNote(added: AddResult): string {
  switch (added.result) {
    case 'added':
      return inBasket(added.product?.name ?? '');
    case 'at-limit':
      return noMoreInStock();
    case 'out-of-stock':
      return outOfStock();
    case 'unknown':
      return noLongerInStore();
  }
}
