import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  addItem,
  basketLines,
  basketSetCookie,
  itemCount,
  parseBasket,
  readBasketCookie,
  removeItem,
  serializeBasket,
  setQuantity,
  type Basket,
  type BasketView,
} from './basket.ts';
import { getProductsByIds, listGroups } from './catalog.ts';
import { openDb } from './db.ts';
import { renderBasketPage, renderCatalogPage, renderNotFound } from './render.ts';

export const PUBLIC_DIR = resolve(import.meta.dirname, '..', 'public');
export const IMAGES_DIR = join(PUBLIC_DIR, 'images');

const IMAGE_TYPES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/**
 * Maps the part of a URL after `/images/` to a file inside `imagesDir`.
 * Returns null when the name is malformed, escapes the folder, or is not a known image type.
 */
export function resolveImagePath(encodedName: string, imagesDir: string = IMAGES_DIR): string | null {
  let name: string;
  try {
    name = decodeURIComponent(encodedName);
  } catch {
    return null;
  }
  if (name === '' || name.includes('\0')) return null;
  if (!(extname(name).toLowerCase() in IMAGE_TYPES)) return null;

  const root = resolve(imagesDir);
  const full = resolve(root, name);
  if (!full.startsWith(root + sep)) return null;
  return full;
}

function sendHtml(
  res: ServerResponse,
  status: number,
  html: string,
  head: boolean,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(head ? undefined : html);
}

function sendNotFound(res: ServerResponse, head: boolean, basketCount = 0): void {
  sendHtml(res, 404, renderNotFound(basketCount), head);
}

function sendText(res: ServerResponse, status: number, text: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(text);
}

/** The largest form body a basket change may send. */
export const MAX_BODY_BYTES = 1024;

const BASKET_ACTIONS = new Set(['/basket/add', '/basket/update', '/basket/remove']);

/** Reads the request body as text; resolves to null when it grows past `limit` bytes. */
function readBody(req: IncomingMessage, limit: number): Promise<string | null> {
  return new Promise((done, fail) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) return done(null);
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (chunk: Buffer) => {
      if (over) return;
      size += chunk.length;
      if (size > limit) {
        over = true;
        chunks.length = 0;
        done(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!over) done(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', fail);
  });
}

/** True when the request has an `Origin` header that names another host than this store. */
function isCrossOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return false;
  try {
    return new URL(origin).host !== req.headers.host;
  } catch {
    return true;
  }
}

/** A positive whole number written only with digits, or null. */
function parseWhole(value: string | null, min: number): number | null {
  if (value === null || !/^\d{1,9}$/.test(value)) return null;
  const n = Number(value);
  return n >= min ? n : null;
}

/** The visitor's basket from the cookie, checked against the database. */
function currentBasket(db: DatabaseSync, req: IncomingMessage): { raw: string | undefined; view: BasketView } {
  const raw = readBasketCookie(req.headers.cookie);
  return { raw, view: basketLines(db, parseBasket(raw)) };
}

/** A `Set-Cookie` header when the stored cookie differs from the cleaned basket. */
function cleanCookieHeader(raw: string | undefined, cleaned: Basket): Record<string, string> {
  if (raw === undefined || raw === serializeBasket(cleaned)) return {};
  return { 'Set-Cookie': basketSetCookie(cleaned) };
}

async function handleBasketPost(db: DatabaseSync, req: IncomingMessage, res: ServerResponse, pathname: string) {
  if (isCrossOrigin(req)) {
    req.resume();
    return sendText(res, 403, 'Forbidden', { Connection: 'close' });
  }
  const body = await readBody(req, MAX_BODY_BYTES);
  if (body === null) {
    req.resume();
    return sendText(res, 413, 'Payload Too Large', { Connection: 'close' });
  }

  const form = new URLSearchParams(body);
  const id = parseWhole(form.get('id'), 1);
  const { view } = currentBasket(db, req);
  let basket = view.cleaned;
  let location = pathname === '/basket/add' ? '/' : '/basket';

  if (id !== null) {
    const product = getProductsByIds(db, [id]).get(id);
    if (pathname === '/basket/add') {
      basket = addItem(basket, product);
      if (product) location = `/#product-${id}`;
    } else if (pathname === '/basket/update') {
      const quantity = parseWhole(form.get('quantity'), 0);
      if (quantity !== null) basket = setQuantity(basket, id, product, quantity);
    } else {
      basket = removeItem(basket, id);
    }
  }

  res.writeHead(303, {
    Location: location,
    'Set-Cookie': basketSetCookie(basket),
    'Content-Length': 0,
    'Cache-Control': 'no-store',
  });
  res.end();
}

function sendServerError(res: ServerResponse, err: unknown): void {
  console.error(err);
  if (!res.headersSent) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
  }
  res.end('Something went wrong. Please try again.');
}

function serveImage(res: ServerResponse, encodedName: string, head: boolean): void {
  const file = resolveImagePath(encodedName);
  if (!file) return sendNotFound(res, head);

  let size: number;
  try {
    const stat = statSync(file);
    if (!stat.isFile()) return sendNotFound(res, head);
    size = stat.size;
  } catch {
    return sendNotFound(res, head);
  }

  res.writeHead(200, {
    'Content-Type': IMAGE_TYPES[extname(file).toLowerCase()]!,
    'Content-Length': size,
    'Cache-Control': 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  if (head) return void res.end();
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res);
}

/** Builds the request handler for the store. */
export function createApp(db: DatabaseSync): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    let pathname: string | null;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      pathname = null;
    }

    const head = req.method === 'HEAD';
    const isBasketAction = pathname !== null && BASKET_ACTIONS.has(pathname);

    if (req.method === 'POST' && isBasketAction) {
      handleBasketPost(db, req, res, pathname!).catch((err: unknown) => sendServerError(res, err));
      return;
    }
    if (req.method !== 'GET' && !head) {
      req.resume();
      res.writeHead(405, {
        Allow: isBasketAction ? 'POST' : 'GET, HEAD',
        'Content-Type': 'text/plain; charset=utf-8',
      });
      res.end('Method Not Allowed');
      return;
    }
    if (isBasketAction) {
      res.writeHead(405, { Allow: 'POST', 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(head ? undefined : 'Method Not Allowed');
      return;
    }
    if (pathname === null) return sendNotFound(res, head);

    try {
      if (pathname.startsWith('/images/')) {
        return serveImage(res, pathname.slice('/images/'.length), head);
      }
      const { raw, view } = currentBasket(db, req);
      const headers = { 'Cache-Control': 'no-store', ...cleanCookieHeader(raw, view.cleaned) };
      if (pathname === '/') {
        return sendHtml(res, 200, renderCatalogPage(listGroups(db), view.cleaned), head, headers);
      }
      if (pathname === '/basket') {
        const page = renderBasketPage(view.lines, view.totalHalere, itemCount(view.cleaned));
        return sendHtml(res, 200, page, head, headers);
      }
      return sendNotFound(res, head, itemCount(view.cleaned));
    } catch (err) {
      sendServerError(res, err);
    }
  };
}

export function startServer(db: DatabaseSync, port: number): Server {
  const server = createServer(createApp(db));
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${port} is already in use. Another program (or another copy of the store) is using it.\n` +
          `Stop that program, or start the store on another port:  PORT=${port + 1} npm start`,
      );
    } else {
      console.error(`Could not start the store: ${err.message}`);
    }
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    const actual = (server.address() as AddressInfo).port;
    console.log(`Kettlebird store is running at http://localhost:${actual}  (press Ctrl+C to stop)`);
  });
  return server;
}

function main(): void {
  const raw = process.env.PORT || '3000';
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT must be a number between 0 and 65535, got "${raw}".`);
    process.exit(1);
  }

  const db = openDb();
  const server = startServer(db, port);

  const stop = (): void => {
    server.close();
    server.closeAllConnections();
    db.close();
    console.log('Kettlebird store stopped.');
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
