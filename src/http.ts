// A very small web layer on top of node:http: routing, cookies, bodies and
// responses. Handlers get a Ctx and return a Res.

import type { IncomingMessage } from 'node:http';
import type { Html } from './html.ts';

export interface Res {
  status: number;
  headers: Record<string, string>;
  body: string | Buffer;
}

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Ctx {
  req: IncomingMessage;
  method: string;
  url: URL;
  params: Record<string, string>;
  cookies: Record<string, string>;
  /** Set-Cookie values to add to the response. */
  setCookies: string[];
  ip: string;
  body(limit?: number): Promise<Buffer>;
  form(): Promise<URLSearchParams>;
}

export type Handler = (ctx: Ctx) => Res | Promise<Res>;

interface Route {
  method: string;
  re: RegExp;
  keys: string[];
  handler: Handler;
}

export class Router {
  private readonly routes: Route[] = [];

  get(pattern: string, handler: Handler): void {
    this.add('GET', pattern, handler);
  }

  post(pattern: string, handler: Handler): void {
    this.add('POST', pattern, handler);
  }

  private add(method: string, pattern: string, handler: Handler): void {
    const keys: string[] = [];
    const source = pattern.replace(/:(\w+)/g, (_, key: string) => {
      keys.push(key);
      return '([^/]+)';
    });
    this.routes.push({ method, re: new RegExp(`^${source}$`), keys, handler });
  }

  match(method: string, path: string): { handler: Handler; params: Record<string, string> } | 'wrong-method' | null {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.re.exec(path);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method && !(method === 'HEAD' && r.method === 'GET')) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1]!)));
      return { handler: r.handler, params };
    }
    return pathMatched ? 'wrong-method' : null;
  }
}

export function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'The upload is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    try {
      out[name] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      // Ignore a cookie we cannot decode.
    }
  }
  return out;
}

export interface CookieOptions {
  maxAge?: number;
  secure: boolean;
  sameSite?: 'Lax' | 'Strict';
  path?: string;
}

export function cookie(name: string, value: string, opts: CookieOptions): string {
  let c = `${name}=${encodeURIComponent(value)}; Path=${opts.path ?? '/'}; HttpOnly; SameSite=${opts.sameSite ?? 'Lax'}`;
  if (opts.maxAge !== undefined) c += `; Max-Age=${opts.maxAge}`;
  if (opts.secure) c += '; Secure';
  return c;
}

// ---- Responses ----

export function page(body: Html | string, status = 200): Res {
  return { status, headers: { 'Content-Type': 'text/html; charset=utf-8' }, body: String(body) };
}

export function text(body: string, status = 200): Res {
  return { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body };
}

export function redirect(location: string, status = 303): Res {
  return { status, headers: { Location: location }, body: '' };
}

// ---- Form fields ----

/** A trimmed text field, cut to max characters. */
export function field(form: URLSearchParams, name: string, max = 200): string {
  return (form.get(name) ?? '').trim().slice(0, max);
}

/** A whole number field. Returns null if the field is not a whole number. */
export function intField(form: URLSearchParams, name: string): number | null {
  const v = (form.get(name) ?? '').trim();
  if (!/^-?\d{1,9}$/.test(v)) return null;
  return Number(v);
}
