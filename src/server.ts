import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { listGroups } from './catalog.ts';
import { openDb } from './db.ts';
import { renderCatalogPage, renderNotFound } from './render.ts';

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

function sendHtml(res: ServerResponse, status: number, html: string, head: boolean): void {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(head ? undefined : html);
}

function sendNotFound(res: ServerResponse, head: boolean): void {
  sendHtml(res, 404, renderNotFound(), head);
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
    const head = req.method === 'HEAD';
    if (req.method !== 'GET' && !head) {
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      return sendNotFound(res, head);
    }

    try {
      if (pathname === '/') {
        return sendHtml(res, 200, renderCatalogPage(listGroups(db)), head);
      }
      if (pathname.startsWith('/images/')) {
        return serveImage(res, pathname.slice('/images/'.length), head);
      }
      return sendNotFound(res, head);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Something went wrong. Please try again.');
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
