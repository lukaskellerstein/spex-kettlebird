import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { esc, layout } from './html.ts';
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

function handle(_db: DatabaseSync, req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname === '/') {
    sendHtml(res, 200, layout(t.storeName, ''));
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
