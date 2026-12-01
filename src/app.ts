// Builds the running store: the request handler and its parts.

import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { makeFormatter } from './format.ts';
import { type Ctx, HttpError, page, parseCookies, readBody, type Res, Router } from './http.ts';
import { html } from './html.ts';
import { logTransport, Mailer, type MailTransport, smtpTransport } from './mail.ts';
import { fakeProvider, type PaymentProvider, stripeProvider } from './payments.ts';
import { adminRoutes } from './routes/admin.ts';
import { storeRoutes } from './routes/store.ts';
import type { Shop } from './shop.ts';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const STATIC_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

export function createShop(
  config: Config,
  db: Db,
  parts: { payments?: PaymentProvider; transport?: MailTransport } = {},
): Shop {
  const payments = parts.payments ?? (config.payments === 'stripe' ? stripeProvider(config) : fakeProvider());
  const transport = parts.transport ?? (config.smtpUrl ? smtpTransport(config.smtpUrl) : logTransport());
  return {
    config,
    db,
    fmt: makeFormatter(config),
    payments,
    mailer: new Mailer(db, transport, config.mailFrom, config.shopEmail),
  };
}

function securityHeaders(config: Config): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; " +
      "form-action 'self' https://checkout.stripe.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
  };
  if (config.baseUrl.startsWith('https:')) h['Strict-Transport-Security'] = 'max-age=31536000';
  return h;
}

function errorPage(status: number, message: string): Res {
  return page(
    html`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${status}</title>
<link rel="stylesheet" href="/static/style.css"></head><body><main class="wrap message-page">
<h1>${status === 500 ? 'Something went wrong' : 'Sorry'}</h1><p>${message}</p><p><a href="/">Back to the store</a></p></main></body></html>`,
    status,
  );
}

/** Behind a proxy, the real address is the last one the proxy added. */
function clientIp(req: http.IncomingMessage, trustProxy: boolean): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (trustProxy && typeof forwarded === 'string' && forwarded) return forwarded.split(',').at(-1)!.trim();
  return req.socket.remoteAddress ?? '';
}

export function createHandler(shop: Shop, opts: { logRequests?: boolean } = {}): http.RequestListener {
  const router = new Router();
  storeRoutes(router, shop);
  adminRoutes(router, shop);
  router.get('/static/:file', (ctx) => {
    const file = ctx.params.file!;
    const type = STATIC_TYPES[path.extname(file)];
    if (!/^[a-z0-9-]+\.[a-z]+$/.test(file) || !type) throw new HttpError(404, 'We cannot find this page.');
    let body: Buffer;
    try {
      body = fs.readFileSync(path.join(PUBLIC_DIR, file));
    } catch {
      throw new HttpError(404, 'We cannot find this page.');
    }
    return { status: 200, headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' }, body };
  });
  const baseHeaders = securityHeaders(shop.config);

  return async (req, res) => {
    const started = Date.now();
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://localhost');
    let body: Promise<Buffer> | null = null;
    let form: Promise<URLSearchParams> | null = null;
    const ctx: Ctx = {
      req,
      method,
      url,
      params: {},
      cookies: parseCookies(req.headers.cookie),
      setCookies: [],
      ip: clientIp(req, shop.config.trustProxy),
      body(limit = 64 * 1024) {
        body ??= readBody(req, limit);
        return body;
      },
      form() {
        form ??= ctx.body().then((b) => new URLSearchParams(b.toString('utf8')));
        return form;
      },
    };

    let result: Res;
    try {
      // A form on another website must not post to us.
      const origin = req.headers.origin;
      if (method === 'POST' && origin && origin !== 'null' && url.pathname !== '/stripe/webhook') {
        let host = '';
        try {
          host = new URL(origin).host;
        } catch {}
        if (host !== req.headers.host) throw new HttpError(403, 'This form came from another website.');
      }
      const match = router.match(method, url.pathname);
      if (match === null) throw new HttpError(404, 'We cannot find this page.');
      if (match === 'wrong-method') throw new HttpError(405, 'This address does not accept this kind of request.');
      ctx.params = match.params;
      result = await match.handler(ctx);
    } catch (err) {
      if (err instanceof HttpError) {
        result = errorPage(err.status, err.message);
      } else {
        console.error(`${method} ${url.pathname} failed:`, err);
        result = errorPage(500, 'Please try again in a minute. If it happens again, write to us.');
      }
    }

    const headers: Record<string, string | string[]> = { ...baseHeaders, 'Cache-Control': 'no-store', ...result.headers };
    if (ctx.setCookies.length) headers['Set-Cookie'] = ctx.setCookies;
    res.writeHead(result.status, headers);
    res.end(method === 'HEAD' ? undefined : result.body);

    if (opts.logRequests !== false && !url.pathname.startsWith('/static/') && !url.pathname.startsWith('/photo/')) {
      console.log(`${method} ${url.pathname} ${result.status} ${Date.now() - started}ms`);
    }
  };
}
