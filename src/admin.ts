import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { checkPassword, findAccount, hashPassword } from './accounts.ts';
import {
  adminNotFoundPage,
  formExpiredPage,
  productFormPage,
  productInput,
  productListPage,
  signInPage,
  uploadTooLargePage,
} from './admin-pages.ts';
import { orderListPage, orderPage } from './admin-order-pages.ts';
import { sendBackup } from './backup.ts';
import { cookieOf, readAnyForm, readForm, redirect, sendHtml, type Upload } from './http.ts';
import {
  endSession,
  newToken,
  sameToken,
  SESSION_COOKIE,
  sessionCookie,
  startSession,
  useSession,
  type Session,
} from './sessions.ts';
import { readProductForm } from './product-form.ts';
import { saveSettings, storeSettings } from './settings.ts';
import { readSettingsForm, settingsInput } from './settings-form.ts';
import { settingsPage } from './settings-page.ts';
import { markShipped, paidOrders, readPaidOrder } from './orders.ts';
import { addProduct, adminProduct, allProducts, setHidden, updateProduct } from './products.ts';
import { clearFailures, isBlocked, recordFailure } from './sign-in-limit.ts';
import { t } from './texts.ts';

/** The cookie that ties the sign-in form to its browser, before there is a session. */
const SIGN_IN_COOKIE = 'kb_signin';
const SIGN_IN_PATH = '/admin/sign-in';
/** The biggest form body the back office reads: a photo of 5 MB and much room for the rest. */
const MAX_UPLOAD = 20 * 1024 * 1024;

/** A hash to check against when the email has no account, so both cases take the same time. */
let dummyHash: Promise<string> | undefined;

async function passwordFits(db: DatabaseSync, email: string, password: string): Promise<number | undefined> {
  const account = findAccount(db, email);
  if (!account) {
    dummyHash ??= hashPassword(newToken());
    await checkPassword(password, await dummyHash);
    return undefined;
  }
  return (await checkPassword(password, account.passwordHash)) ? account.id : undefined;
}

/**
 * GET shows the form. POST checks email and password; a wrong one of the two gives one
 * message (spec 003, A2). 5 wrong passwords for one email stop it for a time (A9).
 */
async function signIn(db: DatabaseSync, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (useSession(db, cookieOf(req, SESSION_COOKIE))) {
    redirect(res, '/admin');
    return;
  }
  const known = cookieOf(req, SIGN_IN_COOKIE);
  const token = known && /^[A-Za-z0-9_-]{43}$/.test(known) ? known : newToken();
  res.setHeader('Set-Cookie', `${SIGN_IN_COOKIE}=${token}; Path=${SIGN_IN_PATH}; HttpOnly; SameSite=Strict`);
  if (req.method !== 'POST') {
    sendHtml(res, 200, signInPage(token));
    return;
  }
  const form = await readForm(req);
  if (!known || !sameToken(form.get('csrf'), known)) {
    sendHtml(res, 403, formExpiredPage());
    return;
  }
  const email = (form.get('email') ?? '').trim();
  const blocked = () => sendHtml(res, 429, signInPage(token, email, t.admin.signInBlocked));
  if (isBlocked(db, email)) {
    blocked();
    return;
  }
  const accountId = await passwordFits(db, email, form.get('password') ?? '');
  // Many tries sent at once all wait for the check: one that ends after the stop is refused too.
  if (isBlocked(db, email)) {
    blocked();
    return;
  }
  if (accountId === undefined) {
    if (recordFailure(db, email)) blocked();
    else sendHtml(res, 401, signInPage(token, email, t.admin.signInWrong));
    return;
  }
  clearFailures(db, email);
  redirect(res, '/admin', {
    'Set-Cookie': [
      sessionCookie(startSession(db, accountId)),
      `${SIGN_IN_COOKIE}=; Path=${SIGN_IN_PATH}; HttpOnly; SameSite=Strict; Max-Age=0`,
    ],
  });
}

function signOut(db: DatabaseSync, req: IncomingMessage, res: ServerResponse): void {
  const token = cookieOf(req, SESSION_COOKIE);
  if (token) endSession(db, token);
  redirect(res, SIGN_IN_PATH, { 'Set-Cookie': sessionCookie('') });
}

/** The back office starts with the list of every product. */
function home(db: DatabaseSync, session: Session, res: ServerResponse): void {
  sendHtml(res, 200, productListPage(allProducts(db), session));
}

/**
 * Adds a product (`id` undefined) or changes one. A field with a problem shows the form
 * again with its message, and saves nothing (spec 003, A6).
 */
function saveProduct(
  db: DatabaseSync,
  session: Session,
  id: number | undefined,
  form: URLSearchParams,
  photo: Upload | undefined,
  res: ServerResponse,
) {
  const product = id === undefined ? undefined : adminProduct(db, id);
  if (id !== undefined && !product) {
    sendHtml(res, 404, adminNotFoundPage(session));
    return;
  }
  const { input, fields, errors } = readProductForm(form, photo);
  if (!fields) {
    sendHtml(res, 422, productFormPage(session, id, input, errors, product));
    return;
  }
  if (id === undefined) addProduct(db, fields);
  else updateProduct(db, id, fields);
  redirect(res, '/admin');
}

/** Saves the settings. A field with a problem shows the form again, and saves nothing (spec 004, A4). */
function changeSettings(db: DatabaseSync, session: Session, form: URLSearchParams, res: ServerResponse): void {
  const { input, settings, errors } = readSettingsForm(form);
  if (!settings) {
    sendHtml(res, 422, settingsPage(session, input, errors));
    return;
  }
  saveSettings(db, settings);
  redirect(res, '/admin/settings?saved');
}

/**
 * The back office: every path under /admin. Only sign-in is open. Every other page and
 * action sends a visitor with no session to sign-in, and every POST checks the CSRF token
 * of the session (spec 003, A3 and A4). Returns false for a path outside /admin.
 */
export async function handleAdmin(db: DatabaseSync, req: IncomingMessage, res: ServerResponse, url: URL) {
  if (!/^\/admin(\/|$)/.test(url.pathname)) return false;
  res.setHeader('Cache-Control', 'no-store');
  const read = req.method === 'GET' || req.method === 'HEAD';
  if (url.pathname === SIGN_IN_PATH && (read || req.method === 'POST')) {
    await signIn(db, req, res);
    return true;
  }
  const session = useSession(db, cookieOf(req, SESSION_COOKIE));
  if (!session) {
    redirect(res, SIGN_IN_PATH);
    return true;
  }
  // Each use moves the end of the session on, and the cookie with it.
  res.setHeader('Set-Cookie', sessionCookie(cookieOf(req, SESSION_COOKIE)!));

  if (req.method === 'POST') {
    const body = await readAnyForm(req, MAX_UPLOAD);
    if (!body) {
      sendHtml(res, 413, uploadTooLargePage(session));
      return true;
    }
    const { form, files } = body;
    if (!sameToken(form.get('csrf'), session.csrf)) {
      sendHtml(res, 403, formExpiredPage());
      return true;
    }
    if (url.pathname === '/admin/sign-out') {
      signOut(db, req, res);
      return true;
    }
    if (url.pathname === '/admin/products') {
      saveProduct(db, session, undefined, form, files.get('photo'), res);
      return true;
    }
    const product = url.pathname.match(/^\/admin\/products\/(\d{1,15})$/);
    if (product) {
      saveProduct(db, session, Number(product[1]), form, files.get('photo'), res);
      return true;
    }
    if (url.pathname === '/admin/settings') {
      changeSettings(db, session, form, res);
      return true;
    }
    const shipped = url.pathname.match(/^\/admin\/orders\/(\d{4}-\d{4,9})\/shipped$/);
    if (shipped) {
      if (markShipped(db, shipped[1]!)) redirect(res, `/admin/orders/${shipped[1]}`);
      else sendHtml(res, 404, adminNotFoundPage(session));
      return true;
    }
    const hide = url.pathname.match(/^\/admin\/products\/(\d{1,15})\/(hide|show)$/);
    if (hide) {
      if (setHidden(db, Number(hide[1]), hide[2] === 'hide')) redirect(res, '/admin');
      else sendHtml(res, 404, adminNotFoundPage(session));
      return true;
    }
  } else if (read) {
    if (url.pathname === '/admin' || url.pathname === '/admin/') {
      home(db, session, res);
      return true;
    }
    if (url.pathname === '/admin/orders') {
      sendHtml(res, 200, orderListPage(paidOrders(db), session));
      return true;
    }
    if (url.pathname === '/admin/backup') {
      await sendBackup(db, res);
      return true;
    }
    if (url.pathname === '/admin/settings') {
      sendHtml(res, 200, settingsPage(session, settingsInput(storeSettings(db)), {}, url.searchParams.has('saved')));
      return true;
    }
    const number = url.pathname.match(/^\/admin\/orders\/(\d{4}-\d{4,9})$/);
    const order = number && readPaidOrder(db, number[1]!);
    if (order?.number && order.paidAt) {
      sendHtml(res, 200, orderPage({ ...order, number: order.number, paidAt: order.paidAt }, session));
      return true;
    }
    if (url.pathname === '/admin/products/new') {
      sendHtml(res, 200, productFormPage(session));
      return true;
    }
    const product = url.pathname.match(/^\/admin\/products\/(\d{1,15})$/);
    const found = product && adminProduct(db, Number(product[1]));
    if (found) {
      sendHtml(res, 200, productFormPage(session, found.id, productInput(found), {}, found));
      return true;
    }
  }
  sendHtml(res, 404, adminNotFoundPage(session));
  return true;
}
