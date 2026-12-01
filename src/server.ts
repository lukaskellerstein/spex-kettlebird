import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import {
  addToBasket,
  BASKET_COOKIE,
  basketCookie,
  sizeOfForm,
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
import { handleAdmin } from './admin.ts';
import { legalPage } from './legal-page.ts';
import { legalTexts, mailAddress, shippingRule } from './settings.ts';
import { esc, layout } from './html.ts';
import { BadRequest, cookieOf, readForm, redirect, sendHtml } from './http.ts';
import { createPendingOrder, endUnpaid, markPaid, readOrder, setPaymentId } from './orders.ts';
import { paymentPendingPage, thanksPage } from './order-pages.ts';
import type { PaymentProvider } from './payment.ts';
import { confirmationMail, senderOf } from './confirmation-mail.ts';
import type { Mailer } from './mail.ts';
import { storePhoto } from './products.ts';
import { storePage } from './store-page.ts';
import { t } from './texts.ts';

/** What the app needs from outside: the payment provider and the mailer. */
export type AppDeps = { payment: PaymentProvider; mailer: Mailer };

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

/** The visitor's basket. A visitor with no basket cookie has an empty one. */
function basketOf(db: DatabaseSync, req: IncomingMessage) {
  const id = cookieOf(req, BASKET_COOKIE);
  const { lines, fixes } = isBasketId(id) ? readBasket(db, id) : { lines: [], fixes: [] };
  const rule = shippingRule(db);
  return { id, lines, fixes, totals: { ...totalsOf(lines, rule), freeOver: rule.freeOver } };
}

function sendBasket(db: DatabaseSync, req: IncomingMessage, url: URL, res: ServerResponse): void {
  const { lines, fixes, totals } = basketOf(db, req);
  const notice = url.searchParams.get('notice');
  sendHtml(res, 200, basketPage(lines, fixes, totals, isBasketNotice(notice) ? notice : undefined));
}

/**
 * GET shows the form. POST checks it and starts the payment. An empty basket goes back to
 * the basket page.
 */
async function checkout(db: DatabaseSync, deps: AppDeps, req: IncomingMessage, res: ServerResponse) {
  const form = req.method === 'POST' ? await readForm(req) : undefined;
  // For a POST, reading the basket is the stock check just before the payment starts (spec
  // 002, A7). From here to createPendingOrder nothing waits, so no other request comes between.
  const { id, lines, fixes, totals } = basketOf(db, req);
  if (!isBasketId(id) || lines.length === 0) {
    if (fixes.length > 0) sendHtml(res, form ? 409 : 200, basketPage(lines, fixes, totals));
    else redirect(res, '/basket');
    return;
  }
  if (!form) {
    sendHtml(res, 200, checkoutPage(lines, fixes, totals));
    return;
  }
  const typed = Object.fromEntries(
    [...CHECKOUT_FIELDS.map(({ input }) => input), 'terms'].map((input) => [input, form.get(input) ?? '']),
  );
  const { values, errors } = readCheckout(form);
  if (fixes.length > 0) {
    sendHtml(res, 409, checkoutPage(lines, fixes, totals, typed, errors, t.checkoutStockChanged));
    return;
  }
  if (Object.keys(errors).length > 0) {
    sendHtml(res, 422, checkoutPage(lines, fixes, totals, typed, errors));
    return;
  }

  const payment = deps.payment;
  const order = createPendingOrder(db, { basketId: id, address: values, lines, totals, provider: payment.name });
  let started: { id: string; payUrl: string };
  try {
    started = await payment.start({
      amount: totals.total,
      reference: order.token,
      returnUrl: `/payment/return/${order.token}`,
    });
  } catch (err) {
    endUnpaid(db, order.id, 'failed');
    throw err;
  }
  setPaymentId(db, order.id, started.id);
  redirect(res, started.payUrl);
}

/**
 * One confirmation mail, only right after the order became paid (spec 002, A11 and A12).
 * If the mail cannot be written, the order stays paid: the error goes to the log.
 */
async function sendConfirmation(db: DatabaseSync, mailer: Mailer, token: string): Promise<void> {
  const order = readOrder(db, token);
  if (!order?.number) return;
  try {
    await mailer.send(confirmationMail({ ...order, number: order.number }, senderOf(mailAddress(db))));
  } catch (err) {
    console.error(err);
  }
}

/**
 * The provider sends the person back here. The store asks the provider for the result
 * (spec 002, D10). Paid: the order is paid once, and the person sees the thank-you page.
 * Cancelled or failed: back to the basket, which stays.
 */
async function paymentReturn(db: DatabaseSync, deps: AppDeps, token: string, res: ServerResponse) {
  const order = readOrder(db, token);
  if (!order) {
    notFound(res);
    return;
  }
  const status = order.paymentId ? await deps.payment.status(order.paymentId) : 'failed';
  if (status === 'paid') {
    const { number, justPaid } = markPaid(db, order.id);
    if (number) {
      if (justPaid) await sendConfirmation(db, deps.mailer, token);
      sendHtml(res, 200, thanksPage(number));
      return;
    }
  }
  if (status === 'pending') {
    sendHtml(res, 200, paymentPendingPage());
    return;
  }
  if (status === 'cancelled' || status === 'failed') endUnpaid(db, order.id, status);
  redirect(res, '/basket?notice=unpaid');
}

type BasketAction = 'add' | 'update' | 'remove';

/** A basket form: add one piece, set the amount, or remove a line. Then back to the basket page. */
async function changeBasket(db: DatabaseSync, req: IncomingMessage, action: BasketAction, res: ServerResponse) {
  const form = await readForm(req);
  const known = cookieOf(req, BASKET_COOKIE);
  const basketId = isBasketId(known) ? known : newBasketId();
  // A known basket got its cookie in handle() already.
  const headers = basketId === known || action === 'remove' ? {} : { 'Set-Cookie': basketCookie(basketId) };

  const product = form.get('product') ?? '';
  // A tea goes into the basket in one of its sizes; a teapot or cup with no size (spec 005, A4).
  const size = sizeOfForm(form.get('size'));
  const amount = form.get('quantity') ?? '';
  let notice: BasketNotice | undefined;
  if (action === 'remove') {
    if (PRODUCT_ID.test(product) && size !== undefined) removeFromBasket(db, basketId, Number(product), size);
  } else if (!PRODUCT_ID.test(product) || size === undefined) {
    notice = 'unavailable';
  } else if (action === 'add') {
    const result = addToBasket(db, basketId, Number(product), size);
    if (result !== 'added') notice = result;
  } else if (!AMOUNT.test(amount)) {
    notice = 'invalid';
  } else {
    const result = setAmount(db, basketId, Number(product), size, Number(amount));
    if (result === 'limit' || result === 'unavailable') notice = result;
  }
  redirect(res, notice ? `/basket?notice=${notice}` : '/basket', headers);
}

const BASKET_ACTIONS: Record<string, BasketAction> = {
  '/basket/add': 'add',
  '/basket/update': 'update',
  '/basket/remove': 'remove',
};

async function handle(db: DatabaseSync, deps: AppDeps, req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (await handleAdmin(db, req, res, url)) return;
  // Each visit to a store page renews the basket cookie, so a basket ends only after 400
  // days with no visit (spec 002, D14). Photos do not count as a visit.
  const known = cookieOf(req, BASKET_COOKIE);
  if (isBasketId(known) && !/^\/photos(\/|$)/.test(url.pathname)) res.setHeader('Set-Cookie', basketCookie(known));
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
  if (read && (url.pathname === '/terms' || url.pathname === '/privacy')) {
    const texts = legalTexts(db);
    const html =
      url.pathname === '/terms'
        ? legalPage(t.termsTitle, texts.terms, t.termsMissing)
        : legalPage(t.privacyTitle, texts.privacy, t.privacyMissing);
    sendHtml(res, 200, html);
    return;
  }
  if (read && url.pathname === '/basket') {
    sendBasket(db, req, url, res);
    return;
  }
  if ((read || req.method === 'POST') && url.pathname === '/checkout') {
    await checkout(db, deps, req, res);
    return;
  }
  const back = url.pathname.match(/^\/payment\/return\/([A-Za-z0-9_-]{22})$/);
  if (read && back) {
    await paymentReturn(db, deps, back[1]!, res);
    return;
  }
  const action = BASKET_ACTIONS[url.pathname];
  if (req.method === 'POST' && action) {
    await changeBasket(db, req, action, res);
    return;
  }
  if (deps.payment.pages && (await deps.payment.pages(req, res, url))) return;
  notFound(res);
}

export function createApp(db: DatabaseSync, deps: AppDeps): Server {
  return createServer((req, res) => {
    handle(db, deps, req, res).catch((err: unknown) => {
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
