import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { getPhoto, listCatalog } from './catalog.ts';
import type { Database } from './db.ts';
import { catalogPage } from './views/catalog.ts';
import { errorPage, notFoundPage } from './views/layout.ts';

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

/** The store's HTTP handler. */
export function createApp({ db, publicDir }: AppOptions): Handler {
  return (req, res) => {
    route(req, res).catch((error: unknown) => {
      console.error(`${req.method} ${req.url} failed:`, error);
      if (res.headersSent) return res.destroy();
      sendHtml(res, 500, errorPage());
    });
  };

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return sendText(res, 405, 'Method not allowed');
    }

    const { pathname } = new URL(req.url ?? '/', 'http://localhost');

    if (pathname === '/') {
      return sendHtml(res, 200, catalogPage(listCatalog(db)), 'no-cache');
    }

    const photo = /^\/photos\/(\d+)$/.exec(pathname);
    if (photo) return sendPhoto(res, Number(photo[1]));

    if (await sendStatic(res, pathname)) return;

    sendHtml(res, 404, notFoundPage());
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
