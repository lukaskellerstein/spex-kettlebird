// The route table of the store. Only GET and HEAD. Every request reads the data
// file again, so the page always shows the current data.

import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { readCatalog } from './catalog.ts';
import { REPO_ROOT } from './config.ts';
import { renderCatalogPage } from './pages/catalog.ts';
import { renderErrorPage, renderMethodNotAllowedPage, renderNotFoundPage } from './pages/errors.ts';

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

function sendPage(req: IncomingMessage, res: ServerResponse, status: number, page: string): void {
  send(req, res, status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': PAGE_CSP,
    'Cache-Control': 'no-cache',
    'Referrer-Policy': 'no-referrer',
  }, page);
}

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

function route(req: IncomingMessage, res: ServerResponse, db: DatabaseSync): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendPage(req, res, 405, renderMethodNotAllowedPage());
    return;
  }
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (pathname === '/') {
    sendPage(req, res, 200, renderCatalogPage(readCatalog(db)));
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

/** The request handler. Any failure gives the short 500 page; details go to the console. */
export function createHandler(db: DatabaseSync): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    try {
      route(req, res, db);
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
  };
}
