import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { groupByKind, listProducts } from './catalog.ts';
import { paths } from './config.ts';
import { formatPrice } from './money.ts';
import { catalogPage, notFoundPage } from './page.ts';
import { serveStatic } from './static.ts';

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

type Options = { publicDir?: string; log?: (message: string) => void };

export function createApp(db: DatabaseSync, options: Options = {}) {
  const publicDir = options.publicDir ?? paths.public;
  const log = options.log ?? ((message: string) => console.error(message));

  function sendHtml(req: IncomingMessage, res: ServerResponse, status: number, body: string): void {
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed\n');
      return;
    }

    const { pathname } = new URL(req.url ?? '/', 'http://localhost');

    if (pathname === '/') {
      sendHtml(req, res, 200, catalogPage(groupByKind(listProducts(db)), formatPrice));
      return;
    }
    if (await serveStatic(publicDir, pathname, req, res)) return;

    sendHtml(req, res, 404, notFoundPage());
  }

  return (req: IncomingMessage, res: ServerResponse): void => {
    handle(req, res).catch((error: unknown) => {
      log(`${req.method} ${req.url} failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Something went wrong. Please try again.\n');
      } else {
        res.destroy();
      }
    });
  };
}
