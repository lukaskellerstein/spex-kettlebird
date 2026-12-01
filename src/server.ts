import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { esc, layout } from './html.ts';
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

function handle(db: DatabaseSync, req: IncomingMessage, res: ServerResponse): void {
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
  notFound(res);
}

export function createApp(db: DatabaseSync): Server {
  return createServer((req, res) => {
    try {
      handle(db, req, res);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) {
        sendHtml(res, 500, layout(t.serverErrorTitle, `<p>${esc(t.serverErrorText)}</p>`));
      } else {
        res.destroy();
      }
    }
  });
}
