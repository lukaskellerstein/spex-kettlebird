import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import {
  addOne,
  basketOf,
  findProduct,
  formatBasket,
  parseBasket,
  priceBasket,
  removeLine,
  setQuantity,
  type Basket,
} from './basket.ts';
import { getPhoto, listCatalog } from './catalog.ts';
import type { Database } from './db.ts';
import { HttpError, isFromThisSite, readCookie, readForm } from './http.ts';
import { basketPage } from './views/basket.ts';
import { catalogPage } from './views/catalog.ts';
import { errorPage, notFoundPage, refusedPage } from './views/layout.ts';

export type AppOptions = { db: Database; publicDir: string };
export type Handler = (req: IncomingMessage, res: ServerResponse) => void;

// The pages load nothing from other sites and run no scripts.
const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

const STATIC_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// The basket lives in this cookie, in the visitor's browser. See src/basket.ts.
export const BASKET_COOKIE = 'basket';
// The basket stays for 2 hours after the last change, or until the order is
// placed. EU guidance (WP29 Opinion 04/2012, page 5) lets a basket cookie skip
// cookie consent if it ends with the browser session or "a couple of hours"
// later. A longer life needs a cookie notice or consent first (decided 2026-12-01).
const BASKET_MAX_AGE = 2 * 60 * 60;

/** The forms that change the basket. Each one answers with a redirect. */
type BasketAction = 'add' | 'update' | 'remove';
const BASKET_ACTIONS = new Map<string, BasketAction>([
  ['/basket/add', 'add'],
  ['/basket/update', 'update'],
  ['/basket/remove', 'remove'],
]);

/** The store's HTTP handler. */
export function createApp({ db, publicDir }: AppOptions): Handler {
  return (req, res) => {
    route(req, res).catch((error: unknown) => {
      if (res.headersSent) return res.destroy();
      if (error instanceof HttpError) {
        // The rest of a refused request body is not read, so close the connection.
        res.setHeader('Connection', 'close');
        return sendHtml(res, error.status, refusedPage());
      }
      console.error(`${req.method} ${req.url} failed:`, error);
      sendHtml(res, 500, errorPage());
    });
  };

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');

    const action = BASKET_ACTIONS.get(pathname);
    if (action) {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
      return changeBasket(req, res, action);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res, 'GET, HEAD');

    // These two pages show the visitor's own basket, so no cache keeps them.
    if (pathname === '/') {
      return sendHtml(res, 200, catalogPage(listCatalog(db), priceBasket(db, readBasket(req))));
    }
    if (pathname === '/basket') {
      return sendHtml(res, 200, basketPage(priceBasket(db, readBasket(req))));
    }

    const photo = /^\/photos\/(\d+)$/.exec(pathname);
    if (photo) return sendPhoto(res, Number(photo[1]));

    if (await sendStatic(res, pathname)) return;

    sendHtml(res, 404, notFoundPage());
  }

  /** Adds, changes or removes a basket line, then sends the visitor back to the page. */
  async function changeBasket(
    req: IncomingMessage,
    res: ServerResponse,
    action: BasketAction,
  ): Promise<void> {
    // Another site must not change a visitor's basket (cross-site request forgery).
    if (!isFromThisSite(req)) throw new HttpError(403, 'The form comes from another site.');
    const form = await readForm(req);
    const productId = wholeNumber(form.get('product'));
    if (productId === undefined || productId < 1) throw new HttpError(400, 'No product.');

    const before = readBasket(req);
    let after: Basket;
    let back = '/basket';
    if (action === 'add') {
      const product = findProduct(db, productId);
      after = product ? addOne(before, product) : before;
      back = product ? `/#product-${product.slug}` : '/';
    } else if (action === 'update') {
      const quantity = wholeNumber(form.get('quantity'));
      if (quantity === undefined) throw new HttpError(400, 'No amount.');
      after = setQuantity(before, productId, quantity);
    } else {
      after = removeLine(before, productId);
    }

    // Keep only the products that are still in the store.
    const value = formatBasket(basketOf(priceBasket(db, after)));
    if (value !== (readCookie(req, BASKET_COOKIE) ?? '')) {
      res.setHeader('Set-Cookie', basketCookie(value));
    }
    res.writeHead(303, { ...SECURITY_HEADERS, Location: back, 'Cache-Control': 'no-store' });
    res.end();
  }

  function sendPhoto(res: ServerResponse, id: number): void {
    const photo = getPhoto(db, id);
    if (!photo) return sendHtml(res, 404, notFoundPage());
    // A photo never changes under its id: a new photo gets a new id.
    send(res, 200, photo.contentType, photo.data, 'public, max-age=31536000, immutable');
  }

  /** Sends a file from public/. Returns false if there is no such file. */
  async function sendStatic(res: ServerResponse, pathname: string): Promise<boolean> {
    let relative: string;
    try {
      relative = normalize(decodeURIComponent(pathname));
    } catch {
      return false;
    }
    const path = join(publicDir, relative);
    if (!path.startsWith(publicDir + sep)) return false;

    const type = STATIC_TYPES[extname(path).toLowerCase()];
    if (!type) return false;
    try {
      if (!(await stat(path)).isFile()) return false;
    } catch {
      return false;
    }
    send(res, 200, type, await readFile(path), 'public, max-age=300');
    return true;
  }
}

function readBasket(req: IncomingMessage): Basket {
  return parseBasket(readCookie(req, BASKET_COOKIE));
}

/** The Set-Cookie value for the basket. An empty basket deletes the cookie. */
function basketCookie(value: string): string {
  const maxAge = value === '' ? 0 : BASKET_MAX_AGE;
  return `${BASKET_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`;
}

/** A whole number from a form field, such as "3". Anything else is undefined. */
function wholeNumber(value: string | null): number | undefined {
  return value !== null && /^\d{1,9}$/.test(value.trim()) ? Number(value.trim()) : undefined;
}

function methodNotAllowed(res: ServerResponse, allow: string): void {
  res.setHeader('Allow', allow);
  sendText(res, 405, 'Method not allowed');
}

function sendHtml(res: ServerResponse, status: number, body: string, cache = 'no-store'): void {
  send(res, status, 'text/html; charset=utf-8', body, cache);
}

function sendText(res: ServerResponse, status: number, body: string): void {
  send(res, status, 'text/plain; charset=utf-8', body, 'no-store');
}

function send(
  res: ServerResponse,
  status: number,
  type: string,
  body: string | Uint8Array,
  cache: string,
): void {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': type,
    'Content-Length': typeof body === 'string' ? Buffer.byteLength(body) : body.byteLength,
    'Cache-Control': cache,
  });
  res.end(body);
}
