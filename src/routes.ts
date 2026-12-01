// The route table of the store. GET and HEAD everywhere, and POST only on the
// 3 basket change addresses. Every request reads the data file again, so the
// page always shows the current data.

import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  addOne,
  BASKET_COOKIE,
  basketCookie,
  formatBasket,
  parseBasket,
  readBasket,
  removeLine,
  setAmount,
  summarize,
  type BasketLine,
} from './basket.ts';
import { readCatalog } from './catalog.ts';
import { REPO_ROOT } from './config.ts';
import { renderBasketPage } from './pages/basket.ts';
import { renderCatalogPage } from './pages/catalog.ts';
import {
  renderBadBasketRequestPage,
  renderBasketMethodPage,
  renderErrorPage,
  renderForeignFormPage,
  renderFormTooLargePage,
  renderMethodNotAllowedPage,
  renderNotFoundPage,
} from './pages/errors.ts';
import { FormError, isSameOrigin, readCookie, readForm } from './request.ts';

export const PUBLIC_DIR = path.join(REPO_ROOT, 'public');

// No script can run on a page, and nothing loads from another host.
const PAGE_CSP = "default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
// A photo opened on its own (an SVG, say) cannot run a script either.
const PHOTO_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

const STATIC_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

type Headers = Record<string, string | number>;

function send(req: IncomingMessage, res: ServerResponse, status: number, headers: Headers, body: string | Uint8Array): void {
  const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  res.writeHead(status, {
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': bytes.byteLength,
    ...headers,
  });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

function sendPage(req: IncomingMessage, res: ServerResponse, status: number, page: string, extra: Headers = {}): void {
  send(req, res, status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': PAGE_CSP,
    'Cache-Control': 'no-cache',
    // Not `no-referrer`: with it, a browser sends `Origin: null` on a form POST,
    // and the basket check refuses the store's own forms. `same-origin` still
    // sends no referrer to another host.
    'Referrer-Policy': 'same-origin',
    ...extra,
  }, page);
}

// Pages that show the basket: the Back button must not show an old amount.
const NO_STORE: Headers = { 'Cache-Control': 'no-store' };

function etagMatches(req: IncomingMessage, etag: string): boolean {
  const header = req.headers['if-none-match'];
  if (!header) return false;
  return header.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag);
}

function sendPhoto(req: IncomingMessage, res: ServerResponse, db: DatabaseSync, id: number): void {
  const photo = db.prepare('SELECT content_type, etag, data FROM photos WHERE id = ?').get(id) as
    | { content_type: string; etag: string; data: Uint8Array }
    | undefined;
  if (!photo) {
    sendPage(req, res, 404, renderNotFoundPage());
    return;
  }
  const etag = `"${photo.etag}"`;
  const headers: Headers = {
    'Content-Type': photo.content_type,
    ETag: etag,
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': PHOTO_CSP,
  };
  if (etagMatches(req, etag)) {
    res.writeHead(304, { ...headers, 'X-Content-Type-Options': 'nosniff' });
    res.end();
    return;
  }
  send(req, res, 200, headers, photo.data);
}

/** A file inside public/, or null for anything else (outside, missing, unknown type). */
function publicFile(rest: string): string | null {
  let relative: string;
  try {
    relative = decodeURIComponent(rest);
  } catch {
    return null;
  }
  if (relative.includes('\0')) return null;
  const file = path.resolve(PUBLIC_DIR, relative);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return null;
  if (!STATIC_TYPES[path.extname(file).toLowerCase()]) return null;
  try {
    return fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

function sendStatic(req: IncomingMessage, res: ServerResponse, rest: string): void {
  const file = publicFile(rest);
  if (!file) {
    sendPage(req, res, 404, renderNotFoundPage());
    return;
  }
  send(req, res, 200, {
    'Content-Type': STATIC_TYPES[path.extname(file).toLowerCase()]!,
    'Cache-Control': 'no-cache',
  }, fs.readFileSync(file));
}

function sendCatalog(req: IncomingMessage, res: ServerResponse, db: DatabaseSync): void {
  const catalog = readCatalog(db);
  // The catalog shows the checked basket, but never writes the cookie: the
  // basket page does that, with the messages that say why.
  const basket = readBasket(db, parseBasket(readCookie(req, BASKET_COOKIE)));
  sendPage(req, res, 200, renderCatalogPage(catalog, summarize(basket)), NO_STORE);
}

/** Sends the cookie only when the browser holds something else than `lines`. */
function cookieHeader(stored: string | undefined, lines: readonly BasketLine[]): Headers {
  return (stored ?? '') === formatBasket(lines) ? {} : { 'Set-Cookie': basketCookie(lines) };
}

function sendBasket(req: IncomingMessage, res: ServerResponse, db: DatabaseSync): void {
  const stored = readCookie(req, BASKET_COOKIE);
  const view = readBasket(db, parseBasket(stored));
  // When the check fixed the basket (or the cookie was broken), the browser
  // gets the fixed basket, so each message shows only once.
  const headers = stored === undefined ? {} : cookieHeader(stored, view.lines);
  sendPage(req, res, 200, renderBasketPage(view), { ...NO_STORE, ...headers });
}

const BASKET_CHANGES = new Set(['/basket/add', '/basket/update', '/basket/remove']);
const PRODUCT_ID = /^\d{1,15}$/;
const AMOUNT = /^\d+$/;

function readProduct(db: DatabaseSync, value: string | null): { id: number; stock: number } | undefined {
  if (value === null || !PRODUCT_ID.test(value)) return undefined;
  return db.prepare('SELECT id, stock FROM products WHERE id = ?').get(Number(value)) as
    | { id: number; stock: number }
    | undefined;
}

/** A whole number from 0 up. A very long number becomes Infinity; setAmount caps it. */
function readAmount(value: string | null): number | null {
  const text = value?.trim() ?? '';
  return AMOUNT.test(text) ? Number(text) : null;
}

/** POST /basket/add, /basket/update and /basket/remove: change, then a 303. */
async function changeBasket(req: IncomingMessage, res: ServerResponse, db: DatabaseSync, pathname: string): Promise<void> {
  if (!isSameOrigin(req)) {
    sendPage(req, res, 403, renderForeignFormPage());
    return;
  }
  let form: URLSearchParams;
  try {
    form = await readForm(req);
  } catch (err) {
    if (!(err instanceof FormError)) throw err;
    if (err.status === 413) {
      // The rest of the body is not read, so the connection cannot be used again.
      sendPage(req, res, 413, renderFormTooLargePage(), { Connection: 'close' });
    } else {
      sendPage(req, res, 400, renderBadBasketRequestPage());
    }
    return;
  }

  const product = readProduct(db, form.get('product'));
  if (!product) {
    sendPage(req, res, 400, renderBadBasketRequestPage());
    return;
  }
  const stored = readCookie(req, BASKET_COOKIE);
  const lines = parseBasket(stored);
  let next: BasketLine[];
  let location = '/basket';
  if (pathname === '/basket/add') {
    next = addOne(lines, product.id, product.stock);
    location = `/#product-${product.id}`;
  } else if (pathname === '/basket/update') {
    const amount = readAmount(form.get('amount'));
    if (amount === null) {
      sendPage(req, res, 400, renderBadBasketRequestPage());
      return;
    }
    next = setAmount(lines, product.id, amount);
  } else {
    next = removeLine(lines, product.id);
  }
  send(req, res, 303, { Location: location, ...cookieHeader(stored, next) }, '');
}

async function route(req: IncomingMessage, res: ServerResponse, db: DatabaseSync): Promise<void> {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (BASKET_CHANGES.has(pathname)) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendPage(req, res, 405, renderBasketMethodPage());
      return;
    }
    await changeBasket(req, res, db, pathname);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendPage(req, res, 405, renderMethodNotAllowedPage());
    return;
  }
  if (pathname === '/') {
    sendCatalog(req, res, db);
    return;
  }
  if (pathname === '/basket') {
    sendBasket(req, res, db);
    return;
  }
  const photo = /^\/photos\/(\d{1,15})$/.exec(pathname);
  if (photo) {
    sendPhoto(req, res, db, Number(photo[1]));
    return;
  }
  if (pathname.startsWith('/static/')) {
    sendStatic(req, res, pathname.slice('/static/'.length));
    return;
  }
  sendPage(req, res, 404, renderNotFoundPage());
}

/**
 * The request handler. A route can be async (a form body comes in as a
 * stream), so the handler awaits it. Any failure gives the short 500 page;
 * the details go to the console. No promise is left unhandled.
 */
export function createHandler(db: DatabaseSync): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    void handle(req, res, db);
  };
}

async function handle(req: IncomingMessage, res: ServerResponse, db: DatabaseSync): Promise<void> {
  try {
    await route(req, res, db);
  } catch (err) {
    console.error(`Kettlebird: ${req.method} ${req.url} failed:`, err);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    try {
      sendPage(req, res, 500, renderErrorPage());
    } catch {
      res.destroy();
    }
  }
}
