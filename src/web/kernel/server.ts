// The only code that touches node:http (AD-3).

import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Log } from '../../lib/log.ts';
import type { SafeHtml } from './html.ts';
import { toHtmlString } from './html.ts';
import type { FileResponse, RouteResponse } from './respond.ts';
import type { Router } from './router.ts';
import { requestPath } from './router.ts';

// The pages a face gives the kernel for the responses it renders itself.
export type ErrorPages = {
  notFound(): SafeHtml;
  error(errorId: string): SafeHtml;
};

export type RequestListener = (req: IncomingMessage, res: ServerResponse) => void;

export type CreateRequestHandlerOptions = {
  router: Router;
  log: Log;
  pages: ErrorPages;
};

type Outgoing = {
  status: number;
  contentType: string;
  body: string | Uint8Array;
  headers?: Record<string, string>;
};

function byteLength(body: string | Uint8Array): number {
  return typeof body === 'string' ? Buffer.byteLength(body) : body.byteLength;
}

// HEAD gets the same headers as GET, and no body.
function send(req: IncomingMessage, res: ServerResponse, outgoing: Outgoing): void {
  res.writeHead(outgoing.status, {
    ...outgoing.headers,
    'Content-Type': outgoing.contentType,
    'Content-Length': String(byteLength(outgoing.body)),
  });
  if (req.method === 'HEAD') res.end();
  else res.end(outgoing.body);
}

// If-None-Match uses the weak comparison: W/ prefixes are ignored, and * matches any tag.
function etagListed(ifNoneMatch: string | undefined, etag: string): boolean {
  if (ifNoneMatch === undefined) return false;
  const strip = (tag: string): string => (tag.startsWith('W/') ? tag.slice(2) : tag);
  return ifNoneMatch.split(',').some((candidate) => {
    const tag = candidate.trim();
    return tag === '*' || strip(tag) === strip(etag);
  });
}

// A file whose ETag the request already holds gets 304 with ETag and Cache-Control only.
function sendFile(req: IncomingMessage, res: ServerResponse, response: FileResponse): void {
  const { etag } = response;
  if (etag !== undefined && etagListed(req.headers['if-none-match'], etag)) {
    const headers: Record<string, string> = { ETag: etag };
    const cacheControl = Object.entries(response.headers).find(([name]) => name.toLowerCase() === 'cache-control');
    if (cacheControl !== undefined) headers['Cache-Control'] = cacheControl[1];
    res.writeHead(304, headers);
    res.end();
    return;
  }
  send(req, res, {
    status: response.status,
    contentType: response.contentType,
    body: response.body,
    headers: etag === undefined ? response.headers : { ...response.headers, ETag: etag },
  });
}

function htmlOutgoing(status: number, body: SafeHtml): Outgoing {
  return { status, contentType: 'text/html; charset=utf-8', body: toHtmlString(body) };
}

export function createRequestHandler({ router, log, pages }: CreateRequestHandlerOptions): RequestListener {
  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? 'GET';
    const path = requestPath(req.url ?? '/');
    let routePattern: string | undefined;
    try {
      const match = router.match(method, path);
      if (match.kind === 'not-found') {
        send(req, res, htmlOutgoing(404, pages.notFound()));
        return;
      }
      if (match.kind === 'method-not-allowed') {
        send(req, res, {
          status: 405,
          contentType: 'text/plain; charset=utf-8',
          body: 'Method Not Allowed\n',
          headers: { Allow: match.allow.join(', ') },
        });
        return;
      }
      routePattern = match.route.pattern;
      const response: RouteResponse = await match.route.handler({ method, path, params: match.params });
      if (response.kind === 'not-found') send(req, res, htmlOutgoing(404, pages.notFound()));
      else if (response.kind === 'file') sendFile(req, res, response);
      else send(req, res, htmlOutgoing(response.status, response.body));
    } catch (error) {
      const errorId = randomBytes(6).toString('hex');
      log.error('request.failed', {
        errorId,
        method,
        route: routePattern ?? null,
        stack: error instanceof Error ? (error.stack ?? error.name) : typeof error,
      });
      if (res.headersSent) {
        res.destroy();
        return;
      }
      try {
        send(req, res, htmlOutgoing(500, pages.error(errorId)));
      } catch {
        send(req, res, {
          status: 500,
          contentType: 'text/plain; charset=utf-8',
          body: `Internal Server Error\nError id: ${errorId}\n`,
        });
      }
    }
  }

  return (req, res) => {
    handle(req, res).catch(() => {
      res.destroy();
    });
  };
}

export type RunningServer = {
  port: number;
  // Stops accepting connections, lets open requests finish, and cuts any
  // connection still open after graceMs.
  close(options?: { graceMs?: number }): Promise<void>;
};

export function listen(handler: RequestListener, { host, port }: { host: string; port: number }): Promise<RunningServer> {
  // Responses still being written, so closing can end their keep-alive connections.
  const inFlight = new Set<ServerResponse>();
  let closing = false;
  const server = createServer((req, res) => {
    inFlight.add(res);
    res.once('close', () => inFlight.delete(res));
    if (closing) res.setHeader('Connection', 'close');
    handler(req, res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const address = server.address() as AddressInfo;
      resolve({
        port: address.port,
        close: ({ graceMs = 10_000 } = {}) =>
          new Promise<void>((resolveClose) => {
            closing = true;
            // A request in flight gets its answer, then its connection closes
            // instead of lingering as keep-alive until the grace period ends.
            for (const res of inFlight) {
              if (!res.headersSent) res.setHeader('Connection', 'close');
            }
            const force = setTimeout(() => server.closeAllConnections(), graceMs);
            force.unref();
            server.close(() => {
              clearTimeout(force);
              resolveClose();
            });
            server.closeIdleConnections();
          }),
      });
    });
  });
}
