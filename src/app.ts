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
import {
  canCheckout,
  EMPTY_DETAILS,
  findOrder,
  isToken,
  newToken,
  orderTokenForKey,
  placeOrder,
  readDetails,
} from './checkout.ts';
import type { Database } from './db.ts';
import { HttpError, isFromThisSite, readCookie, readForm } from './http.ts';
import { basketPage } from './views/basket.ts';
import { catalogPage } from './views/catalog.ts';
import { checkoutPage, orderPage } from './views/checkout.ts';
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

/** Where the checkout sends a visitor whose basket is short of stock. */
const BASKET_STOCK_REFUSED = '/basket?refused=stock';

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
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost');

    const action = BASKET_ACTIONS.get(pathname);
    if (action) {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST');
      return changeBasket(req, res, action);
    }

    if (pathname === '/checkout' && req.method === 'POST') return checkout(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return methodNotAllowed(res, pathname === '/checkout' ? 'GET, HEAD, POST' : 'GET, HEAD');
    }

    // These pages show the visitor's own basket or order, so no cache keeps them.
    if (pathname === '/') {
      return sendHtml(res, 200, catalogPage(listCatalog(db), priceBasket(db, readBasket(req))));
    }
    if (pathname === '/basket') {
      const stockRefused = searchParams.get('refused') === 'stock';
      return sendHtml(res, 200, basketPage(priceBasket(db, readBasket(req)), { stockRefused }));
    }
    if (pathname === '/checkout') return showCheckout(req, res);

    const orderToken = /^\/orders\/([^/]+)$/.exec(pathname)?.[1];
    if (orderToken !== undefined) {
      const order = isToken(orderToken) ? findOrder(db, orderToken) : undefined;
      if (!order) return sendHtml(res, 404, notFoundPage());
      return sendHtml(res, 200, orderPage(order, priceBasket(db, readBasket(req)).count));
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
    redirect(res, back);
  }

  /** The checkout form, with an empty address. A basket that cannot be ordered goes back. */
  function showCheckout(req: IncomingMessage, res: ServerResponse): void {
    const basket = priceBasket(db, readBasket(req));
    if (basket.lines.length === 0) return redirect(res, '/basket');
    if (!canCheckout(basket)) return redirect(res, BASKET_STOCK_REFUSED);
    sendHtml(res, 200, checkoutPage({ basket, details: EMPTY_DETAILS, errors: {}, formKey: newToken() }));
  }

  /** Places the order, empties the basket, and sends the visitor to the order page. */
  async function checkout(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Another site must not place an order with a visitor's basket.
    if (!isFromThisSite(req)) throw new HttpError(403, 'The form comes from another site.');
    const form = await readForm(req);
    const formKey = form.get('key') ?? '';
    const seenTotalCents = wholeNumber(form.get('total'));
    if (!isToken(formKey) || seenTotalCents === undefined) {
      throw new HttpError(400, 'The checkout form has no key or no total.');
    }

    // A second click on the button: show the order that the first click placed.
    const placed = orderTokenForKey(db, formKey);
    if (placed) return redirect(res, `/orders/${placed}`, basketCookie(''));

    const basket = readBasket(req);
    const priced = priceBasket(db, basket);
    if (priced.lines.length === 0) return redirect(res, '/basket');
    if (!canCheckout(priced)) return redirect(res, BASKET_STOCK_REFUSED);

    const { details, errors } = readDetails(form);
    if (Object.keys(errors).length > 0) {
      return sendHtml(res, 422, checkoutPage({ basket: priced, details, errors, formKey }));
    }

    // placeOrder checks the basket again, in the same transaction as the save.
    const result = placeOrder(db, basket, details, { formKey, seenTotalCents });
    if (result.ok) return redirect(res, `/orders/${result.token}`, basketCookie(''));
    if (result.reason === 'empty') return redirect(res, '/basket');
    if (result.reason === 'stock') return redirect(res, BASKET_STOCK_REFUSED);
    // The price or the shipping changed after the visitor saw the total.
    sendHtml(res, 409, checkoutPage({ basket: result.basket, details, errors: {}, formKey, totalChanged: true }));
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

/** Sends the visitor to another page, after a form (303 See Other). */
function redirect(res: ServerResponse, location: string, cookie?: string): void {
  if (cookie) res.setHeader('Set-Cookie', cookie);
  res.writeHead(303, { ...SECURITY_HEADERS, Location: location, 'Cache-Control': 'no-store' });
  res.end();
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
