// The only code that touches node:http (AD-3).

import { randomBytes } from 'node:crypto';
import { createServer, STATUS_CODES } from 'node:http';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Clock } from '../../lib/clock.ts';
import type { Log } from '../../lib/log.ts';
import { errorCodeFields } from '../../lib/log.ts';
import { bodyLimit, bodyTypeAccepted, declaredLength, discardBody, parseMultipart, readBody } from './body.ts';
import type { SetCookie } from './cookies.ts';
import { parseCookies, renderSetCookie } from './cookies.ts';
import { allowedHosts, clientIp, hostAllowed, isSafeMethod, securityHeaders, unsafeRequestAllowed } from './guards.ts';
import type { SafeHtml } from './html.ts';
import { toHtmlString } from './html.ts';
import type { FileResponse, RouteResponse } from './respond.ts';
import type { RouteBody, RouteRequest, Router, TimingLabel } from './router.ts';
import { requestPath, requestQuery } from './router.ts';

// The pages a face gives the kernel for the responses it renders itself.
export type ErrorPages = {
  notFound(): SafeHtml;
  error(errorId: string): SafeHtml;
};

export type RequestListener = (req: IncomingMessage, res: ServerResponse) => void;

export type CreateRequestHandlerOptions = {
  router: Router;
  log: Log;
  clock: Clock;
  pages: ErrorPages;
  // The store's origin (AD-24): requests for another Host get 421, unsafe
  // requests must come from it, and https turns on HSTS and Secure cookies.
  publicOrigin: string;
  // Whether clientIp reads the rightmost X-Forwarded-For entry (AD-24).
  trustProxy: boolean;
  // Receives each request's timing label and duration (AD-23).
  recordTiming?: (label: TimingLabel, ms: number) => void;
};

type Outgoing = {
  status: number;
  contentType: string;
  body: string | Uint8Array;
  headers?: Record<string, string>;
  cookies?: string[];
};

function byteLength(body: string | Uint8Array): number {
  return typeof body === 'string' ? Buffer.byteLength(body) : body.byteLength;
}

// A response can go out before the request's body was read (a refusal, or a
// route that reads none). The rest is then discarded rather than answered with
// `Connection: close`, which loses the response to a reset while the client
// still uploads; past the discard limit the connection is cut.
function releaseBody(req: IncomingMessage): void {
  discardBody(req, () => req.socket.destroy());
}

// HEAD gets the same headers as GET, and no body. Headers given here replace
// the kernel's defaults of the same name, whatever their case.
function send(req: IncomingMessage, res: ServerResponse, outgoing: Outgoing): void {
  releaseBody(req);
  const headers: OutgoingHttpHeaders = {
    ...outgoing.headers,
    'Content-Type': outgoing.contentType,
    'Content-Length': String(byteLength(outgoing.body)),
  };
  if (outgoing.cookies !== undefined && outgoing.cookies.length > 0) headers['Set-Cookie'] = outgoing.cookies;
  res.writeHead(outgoing.status, headers);
  if (req.method === 'HEAD') res.end();
  else res.end(outgoing.body);
}

// The plain-text answer for a status the kernel decides itself.
function sendText(req: IncomingMessage, res: ServerResponse, status: number, headers?: Record<string, string>): void {
  const outgoing: Outgoing = { status, contentType: 'text/plain; charset=utf-8', body: `${STATUS_CODES[status] ?? 'Error'}\n` };
  if (headers !== undefined) outgoing.headers = headers;
  send(req, res, outgoing);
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
    releaseBody(req);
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

function htmlOutgoing(status: number, body: SafeHtml, cookies?: string[]): Outgoing {
  const outgoing: Outgoing = { status, contentType: 'text/html; charset=utf-8', body: toHtmlString(body) };
  if (cookies !== undefined) outgoing.cookies = cookies;
  return outgoing;
}

// The route and label a request's timing line names: the matched route's, or a
// fixed pattern, never the raw path (AD-23).
type Timing = { route: string; label: TimingLabel };

// What the body helpers hand the handler, read before it runs.
type ReadBody = { form?: URLSearchParams; raw?: Uint8Array; multipart?: FormData };

function bodyHelper<T>(declared: RouteBody | undefined, kind: string, value: T | undefined): () => T {
  return () => {
    if (value === undefined) {
      throw new Error(`this route declared ${declared === undefined ? 'no body' : 'another body kind'}, not ${kind}`);
    }
    return value;
  };
}

export function createRequestHandler({
  router,
  log,
  clock,
  pages,
  publicOrigin,
  trustProxy,
  recordTiming,
}: CreateRequestHandlerOptions): RequestListener {
  const origin = new URL(publicOrigin);
  if (origin.origin !== publicOrigin) throw new Error('publicOrigin must be an origin, such as https://shop.example');
  const secure = origin.protocol === 'https:';
  const defaultHeaders = securityHeaders(origin);
  const hosts = allowedHosts(origin);
  const renderCookies = (cookies: SetCookie[]): string[] => cookies.map((cookie) => renderSetCookie(cookie, { secure }));

  // Reads the body the route declared, within its limit. Answers 413 or 400
  // itself and returns undefined when the handler must not run.
  async function readDeclaredBody(
    req: IncomingMessage,
    res: ServerResponse,
    body: RouteBody,
  ): Promise<ReadBody | undefined> {
    const limit = bodyLimit(body);
    const declared = declaredLength(req.headers['content-length']);
    if (declared !== undefined && declared > limit) {
      sendText(req, res, 413);
      return undefined;
    }
    const read = await readBody(req, limit, () => req.socket.destroy());
    if (!read.ok) {
      // An aborted request has no one left to answer.
      if (read.reason === 'too-large') sendText(req, res, 413);
      return undefined;
    }
    if (body === 'form') return { form: new URLSearchParams(read.bytes.toString('utf8')) };
    if (body === 'raw') return { raw: new Uint8Array(read.bytes) };
    const multipart = await parseMultipart(read.bytes, req.headers['content-type'] ?? '');
    if (multipart === undefined) {
      sendText(req, res, 400);
      return undefined;
    }
    return { multipart };
  }

  async function handle(req: IncomingMessage, res: ServerResponse, timing: Timing): Promise<void> {
    const method = req.method ?? 'GET';
    const target = req.url ?? '/';
    const path = requestPath(target);
    let routePattern: string | undefined;
    try {
      // Guards fail closed: no route runs for a foreign Host or a cross-site unsafe request.
      if (!hostAllowed(req.headers.host, hosts)) {
        sendText(req, res, 421);
        return;
      }
      if (!isSafeMethod(method) && !unsafeRequestAllowed(req.headers, origin.origin)) {
        sendText(req, res, 403);
        return;
      }

      const match = router.match(method, path);
      if (match.kind === 'not-found') {
        send(req, res, htmlOutgoing(404, pages.notFound()));
        return;
      }
      if (match.kind === 'method-not-allowed') {
        sendText(req, res, 405, { Allow: match.allow.join(', ') });
        return;
      }
      const { route, params } = match;
      routePattern = route.pattern;
      timing.route = route.pattern;
      timing.label = route.label;

      if (!bodyTypeAccepted(route.body, req.headers['content-type'])) {
        sendText(req, res, 415);
        return;
      }
      let body: ReadBody = {};
      if (route.body !== undefined) {
        const read = await readDeclaredBody(req, res, route.body);
        if (read === undefined) return;
        body = read;
      }

      const request: RouteRequest = {
        method,
        path,
        params,
        query: requestQuery(target),
        cookies: parseCookies(req.headers.cookie),
        clientIp: clientIp(req, trustProxy),
        form: bodyHelper(route.body, 'form', body.form),
        rawBody: bodyHelper(route.body, 'raw', body.raw),
        multipart: bodyHelper(route.body, 'multipart', body.multipart),
      };
      const response: RouteResponse = await route.handler(request);
      if (response.kind === 'not-found') send(req, res, htmlOutgoing(404, pages.notFound()));
      else if (response.kind === 'file') sendFile(req, res, response);
      else if (response.kind === 'html') send(req, res, htmlOutgoing(response.status, response.body, renderCookies(response.cookies)));
      else if (response.kind === 'text') {
        send(req, res, {
          status: response.status,
          contentType: 'text/plain; charset=utf-8',
          body: response.body,
          headers: response.headers,
          cookies: renderCookies(response.cookies),
        });
      } else {
        send(req, res, {
          status: 303,
          contentType: 'text/plain; charset=utf-8',
          body: '',
          headers: { Location: response.location },
          cookies: renderCookies(response.cookies),
        });
      }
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
    const start = clock.monotonicMs();
    const timing: Timing = { route: '(none)', label: 'system' };
    // One line per request once its response is done or cut (AD-23); the
    // route pattern only, never the path or query.
    res.once('close', () => {
      const ms = Math.round((clock.monotonicMs() - start) * 10) / 10;
      log.info('request', {
        method: req.method ?? 'GET',
        route: timing.route,
        status: res.headersSent ? res.statusCode : null,
        ms,
        label: timing.label,
      });
      try {
        recordTiming?.(timing.label, ms);
      } catch (error) {
        log.error('timing.record_failed', errorCodeFields(error));
      }
    });
    for (const [name, value] of Object.entries(defaultHeaders)) res.setHeader(name, value);
    handle(req, res, timing).catch(() => {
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
  // A request with no Host reaches the kernel's own check (421) rather than
  // Node's 400, so every refusal is answered and timed the same way.
  const server = createServer({ requireHostHeader: false }, (req, res) => {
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
