import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import {
  addToBasket,
  BASKET_COOKIE,
  isBasketId,
  newBasketId,
  readBasket,
  removeFromBasket,
  setAmount,
  totalsOf,
} from './basket.ts';
import { basketPage, isBasketNotice, type BasketNotice } from './basket-page.ts';
import { CHECKOUT_FIELDS, readCheckout } from './checkout.ts';
import { checkoutPage } from './checkout-page.ts';
import { shippingCharge } from './settings.ts';
import { esc, layout } from './html.ts';
import { BadRequest, cookieOf, readForm, redirect } from './http.ts';
import { storePhoto } from './products.ts';
import { storePage } from './store-page.ts';
import { t } from './texts.ts';

export function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(html);
}

function notFound(res: ServerResponse): void {
  sendHtml(res, 404, layout(t.notFoundTitle, `<h2>${esc(t.notFoundTitle)}</h2><p>${esc(t.notFoundText)}</p>`));
}

function sendPhoto(db: DatabaseSync, id: number, res: ServerResponse): void {
  const photo = storePhoto(db, id);
  if (!photo) {
    notFound(res);
    return;
  }
  res.writeHead(200, {
    'Content-Type': photo.type,
    'Content-Length': photo.bytes.byteLength,
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    // An SVG opened on its own runs no script.
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });
  res.end(photo.bytes);
}

const PRODUCT_ID = /^\d{1,15}$/;
const AMOUNT = /^\d{1,6}$/;
/** The basket cookie lasts 30 days (spec 002, Decisions). */
const BASKET_COOKIE_SECONDS = 30 * 24 * 60 * 60;

/** The visitor's basket. A visitor with no basket cookie has an empty one. */
function basketOf(db: DatabaseSync, req: IncomingMessage) {
  const id = cookieOf(req, BASKET_COOKIE);
  const { lines, fixes } = isBasketId(id) ? readBasket(db, id) : { lines: [], fixes: [] };
  return { id, lines, fixes, totals: totalsOf(lines, shippingCharge(db)) };
}

function sendBasket(db: DatabaseSync, req: IncomingMessage, url: URL, res: ServerResponse): void {
  const { lines, fixes, totals } = basketOf(db, req);
  const notice = url.searchParams.get('notice');
  sendHtml(res, 200, basketPage(lines, fixes, totals, isBasketNotice(notice) ? notice : undefined));
}

/** GET shows the form. POST checks it. An empty basket goes back to the basket page. */
async function checkout(db: DatabaseSync, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const form = req.method === 'POST' ? await readForm(req) : undefined;
  const { lines, fixes, totals } = basketOf(db, req);
  if (lines.length === 0) {
    redirect(res, '/basket');
    return;
  }
  if (!form) {
    sendHtml(res, 200, checkoutPage(lines, fixes, totals));
    return;
  }
  const typed = Object.fromEntries(CHECKOUT_FIELDS.map(({ input }) => [input, form.get(input) ?? '']));
  const { errors } = readCheckout(form);
  const status = Object.keys(errors).length > 0 ? 422 : 200;
  sendHtml(res, status, checkoutPage(lines, fixes, totals, typed, errors));
}

type BasketAction = 'add' | 'update' | 'remove';

/** A basket form: add one piece, set the amount, or remove a line. Then back to the basket page. */
async function changeBasket(db: DatabaseSync, req: IncomingMessage, action: BasketAction, res: ServerResponse) {
  const form = await readForm(req);
  const known = cookieOf(req, BASKET_COOKIE);
  const basketId = isBasketId(known) ? known : newBasketId();
  const headers =
    basketId === known || action === 'remove'
      ? {}
      : { 'Set-Cookie': `${BASKET_COOKIE}=${basketId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${BASKET_COOKIE_SECONDS}` };

  const product = form.get('product') ?? '';
  const amount = form.get('quantity') ?? '';
  let notice: BasketNotice | undefined;
  if (action === 'remove') {
    if (PRODUCT_ID.test(product)) removeFromBasket(db, basketId, Number(product));
  } else if (!PRODUCT_ID.test(product)) {
    notice = 'unavailable';
  } else if (action === 'add') {
    const result = addToBasket(db, basketId, Number(product));
    if (result !== 'added') notice = result;
  } else if (!AMOUNT.test(amount)) {
    notice = 'invalid';
  } else {
    const result = setAmount(db, basketId, Number(product), Number(amount));
    if (result === 'limit' || result === 'unavailable') notice = result;
  }
  redirect(res, notice ? `/basket?notice=${notice}` : '/basket', headers);
}

const BASKET_ACTIONS: Record<string, BasketAction> = {
  '/basket/add': 'add',
  '/basket/update': 'update',
  '/basket/remove': 'remove',
};

async function handle(db: DatabaseSync, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const read = req.method === 'GET' || req.method === 'HEAD';
  if (read && url.pathname === '/') {
    sendHtml(res, 200, storePage(db));
    return;
  }
  const photo = url.pathname.match(/^\/photos\/(\d{1,15})$/);
  if (read && photo) {
    sendPhoto(db, Number(photo[1]), res);
    return;
  }
  if (read && url.pathname === '/basket') {
    sendBasket(db, req, url, res);
    return;
  }
  if ((read || req.method === 'POST') && url.pathname === '/checkout') {
    await checkout(db, req, res);
    return;
  }
  const action = BASKET_ACTIONS[url.pathname];
  if (req.method === 'POST' && action) {
    await changeBasket(db, req, action, res);
    return;
  }
  notFound(res);
}

export function createApp(db: DatabaseSync): Server {
  return createServer((req, res) => {
    handle(db, req, res).catch((err: unknown) => {
      if (err instanceof BadRequest) {
        sendHtml(res, 400, layout(t.badRequestTitle, `<h2>${esc(t.badRequestTitle)}</h2><p>${esc(t.badRequestText)}</p>`));
        return;
      }
      console.error(err);
      if (!res.headersSent) {
        sendHtml(res, 500, layout(t.serverErrorTitle, `<p>${esc(t.serverErrorText)}</p>`));
      } else {
        res.destroy();
      }
    });
  });
}
