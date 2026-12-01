import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import {
  addToBasket,
  BASKET_COOKIE,
  basketCookie,
  parseBasket,
  priceBasket,
  removeFromBasket,
  setQuantity,
  type Basket,
} from './basket.ts';
import { getProduct, groupByKind, listProducts } from './catalog.ts';
import { paths } from './config.ts';
import { HttpError, isCrossSite, readCookie, readForm, wholeNumber } from './http.ts';
import { formatPrice } from './money.ts';
import { basketPage, catalogPage, messagePage, notFoundPage } from './page.ts';
import { serveStatic } from './static.ts';

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

/** The forms that change the basket. Each one answers with a redirect. */
const BASKET_FORMS = new Set(['/basket/add', '/basket/set', '/basket/remove']);

type Options = { publicDir?: string; log?: (message: string) => void };

export function createApp(db: DatabaseSync, options: Options = {}) {
  const publicDir = options.publicDir ?? paths.public;
  const log = options.log ?? ((message: string) => console.error(message));

  function sendHtml(req: IncomingMessage, res: ServerResponse, status: number, body: string): void {
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  function methodNotAllowed(res: ServerResponse, allow: string): void {
    res.writeHead(405, { Allow: allow, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed\n');
  }

  function basketOf(req: IncomingMessage): Basket {
    return parseBasket(readCookie(req, BASKET_COOKIE));
  }

  /** Runs one basket form, stores the new basket in the cookie, and redirects. */
  async function changeBasket(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    if (isCrossSite(req)) throw new HttpError(403, 'This form must come from the store itself.');
    const form = await readForm(req);
    const productId = wholeNumber(form.get('product'), 1);
    let basket = basketOf(req);
    let next = '/basket';

    if (pathname === '/basket/remove') {
      basket = removeFromBasket(basket, productId);
    } else {
      const product = getProduct(db, productId);
      if (!product) throw new HttpError(404, 'We cannot find that item. It is no longer in the store.');
      if (pathname === '/basket/add') {
        basket = addToBasket(basket, product);
        next = `/#product-${product.id}`;
      } else {
        basket = setQuantity(basket, product, wholeNumber(form.get('quantity'), 0));
      }
    }

    res.writeHead(303, { Location: next, 'Set-Cookie': basketCookie(basket), 'Cache-Control': 'no-store' });
    res.end();
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);

    const { pathname } = new URL(req.url ?? '/', 'http://localhost');

    if (BASKET_FORMS.has(pathname)) {
      if (req.method === 'POST') await changeBasket(req, res, pathname);
      else methodNotAllowed(res, 'POST');
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      methodNotAllowed(res, 'GET, HEAD');
      return;
    }

    if (pathname === '/') {
      const products = listProducts(db);
      const basket = priceBasket(basketOf(req), products);
      sendHtml(req, res, 200, catalogPage(groupByKind(products), basket, formatPrice));
      return;
    }
    if (pathname === '/basket') {
      sendHtml(req, res, 200, basketPage(priceBasket(basketOf(req), listProducts(db)), formatPrice));
      return;
    }
    if (await serveStatic(publicDir, pathname, req, res)) return;

    sendHtml(req, res, 404, notFoundPage());
  }

  return (req: IncomingMessage, res: ServerResponse): void => {
    handle(req, res).catch((error: unknown) => {
      if (error instanceof HttpError && !res.headersSent) {
        // The rest of a form that is too large is not read, so this connection cannot carry another request.
        if (error.status === 413) res.setHeader('Connection', 'close');
        sendHtml(req, res, error.status, messagePage(error.message));
        return;
      }
      log(`${req.method} ${req.url} failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Something went wrong. Please try again.\n');
      } else {
        res.destroy();
      }
    });
  };
}
