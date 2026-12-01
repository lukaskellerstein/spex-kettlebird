import type { IncomingMessage, ServerResponse } from 'node:http';
import { SafeHtml } from './html.ts';

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type CookieOptions = {
  maxAgeSeconds?: number;
  path?: string;
  sameSite?: 'Lax' | 'Strict';
};

export type Reply = {
  status: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
};

export type Ctx = {
  req: IncomingMessage;
  method: string;
  url: URL;
  params: Record<string, string>;
  cookies: Record<string, string>;
  ip: string;
  setCookie(name: string, value: string, options?: CookieOptions): void;
  clearCookie(name: string, path?: string): void;
  /** The request body as bytes. Throws 413 if it is larger than the route allows. */
  rawBody(): Promise<Buffer>;
  /** Parsed form body (urlencoded or multipart). Throws 400/413/415 on bad input. */
  body(): Promise<FormData>;
};

export type Handler = (ctx: Ctx) => Reply | Promise<Reply>;

export type Route = {
  method: 'GET' | 'POST';
  path: string;
  handler: Handler;
  /** Largest accepted request body in bytes. Default 64 KB. */
  maxBody?: number;
};

type CompiledRoute = Route & { regex: RegExp; keys: string[] };

const DEFAULT_MAX_BODY = 64 * 1024;

const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};

export function htmlReply(body: SafeHtml, status = 200): Reply {
  return { status, headers: { 'Content-Type': 'text/html; charset=utf-8' }, body: body.value };
}

/** 303 See Other: after a POST, the browser follows with a GET. */
export function redirect(location: string): Reply {
  return { status: 303, headers: { Location: location } };
}

export function formString(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

export function formFile(form: FormData, name: string): File | null {
  const value = form.get(name);
  return value instanceof File && value.size > 0 ? value : null;
}

function compile(route: Route): CompiledRoute {
  const keys: string[] = [];
  const pattern = route.path
    .split('/')
    .map((part) => {
      if (part.startsWith(':')) {
        keys.push(part.slice(1));
        return '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { ...route, regex: new RegExp(`^${pattern}$`), keys };
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    const raw = part.slice(eq + 1).trim();
    try {
      out[name] = decodeURIComponent(raw);
    } catch {
      out[name] = raw;
    }
  }
  return out;
}

function serializeCookie(name: string, value: string, o: CookieOptions = {}): string {
  let c = `${name}=${encodeURIComponent(value)}; Path=${o.path ?? '/'}; HttpOnly; SameSite=${o.sameSite ?? 'Lax'}`;
  if (o.maxAgeSeconds !== undefined) c += `; Max-Age=${o.maxAgeSeconds}`;
  return c;
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > limit) throw new HttpError(413, 'Požadavek je příliš velký.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Požadavek je příliš velký.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * A browser marks a form that another web site sends to us. Such a POST
 * could change a basket or an order without the person knowing (CSRF).
 * Server-to-server calls (payment notifications) send neither header.
 */
function isCrossSite(req: IncomingMessage): boolean {
  if (req.headers['sec-fetch-site'] === 'cross-site') return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  if (origin === 'null') return true;
  try {
    return new URL(origin).host !== req.headers.host;
  } catch {
    return true;
  }
}

export type ErrorRenderer = (status: number, message: string) => Reply;

export function createRouter(routes: Route[], renderError: ErrorRenderer) {
  const compiled = routes.map(compile);

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const setCookies: string[] = [];
    let reply: Reply;
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const method = req.method === 'HEAD' ? 'GET' : (req.method ?? 'GET');
      let match: { route: CompiledRoute; params: Record<string, string> } | null = null;
      let pathMatched = false;
      for (const route of compiled) {
        const m = route.regex.exec(url.pathname);
        if (!m) continue;
        pathMatched = true;
        if (route.method !== method) continue;
        const params: Record<string, string> = {};
        route.keys.forEach((key, i) => {
          try {
            params[key] = decodeURIComponent(m[i + 1]!);
          } catch {
            throw new HttpError(404, 'Stránka nenalezena.');
          }
        });
        match = { route, params };
        break;
      }
      if (!match) {
        throw pathMatched ? new HttpError(405, 'Tato metoda zde není povolená.') : new HttpError(404, 'Stránka nenalezena.');
      }
      if (method === 'POST' && isCrossSite(req)) {
        throw new HttpError(403, 'Formulář přišel z cizí stránky. Otevřete prosím obchod přímo a zkuste to znovu.');
      }

      let rawPromise: Promise<Buffer> | null = null;
      let bodyPromise: Promise<FormData> | null = null;
      const route = match.route;
      const rawBody = () => (rawPromise ??= readBody(req, route.maxBody ?? DEFAULT_MAX_BODY));
      const ctx: Ctx = {
        req,
        method,
        url,
        params: match.params,
        cookies: parseCookies(req.headers.cookie),
        ip: req.socket.remoteAddress ?? 'unknown',
        setCookie: (name, value, options) => setCookies.push(serializeCookie(name, value, options)),
        clearCookie: (name, path) => setCookies.push(serializeCookie(name, '', { path, maxAgeSeconds: 0 })),
        rawBody,
        body: () => {
          bodyPromise ??= (async () => {
            const type = req.headers['content-type'] ?? '';
            if (!type.startsWith('application/x-www-form-urlencoded') && !type.startsWith('multipart/form-data')) {
              throw new HttpError(415, 'Nepodporovaný formát formuláře.');
            }
            const buffer = await rawBody();
            try {
              const request = new Request('http://localhost/', {
                method: 'POST',
                headers: { 'content-type': type },
                body: new Uint8Array(buffer),
              });
              return await request.formData();
            } catch {
              throw new HttpError(400, 'Formulář se nepodařilo přečíst.');
            }
          })();
          return bodyPromise;
        },
      };
      reply = await route.handler(ctx);
    } catch (err) {
      if (err instanceof HttpError) {
        reply = renderError(err.status, err.message);
        if (err.status === 413) reply.headers = { ...reply.headers, Connection: 'close' };
      } else {
        console.error('Unhandled error for', req.method, req.url, err);
        reply = renderError(500, 'Něco se pokazilo. Zkuste to prosím znovu.');
      }
    }

    const headers: Record<string, string | string[]> = { ...SECURITY_HEADERS, ...reply.headers };
    if (setCookies.length) headers['Set-Cookie'] = setCookies;
    if (!('Cache-Control' in headers)) headers['Cache-Control'] = 'no-store';
    res.writeHead(reply.status, headers);
    res.end(req.method === 'HEAD' ? undefined : reply.body);
  };
}
