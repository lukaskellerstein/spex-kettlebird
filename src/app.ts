import { readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import type { Ctx, Deps } from "./context.ts";
import { HttpError, htmlResponse, parseCookies } from "./lib/http.ts";
import { Router } from "./lib/router.ts";
import { errorPage } from "./views/layout.ts";
import { errorInfo } from "./log.ts";
import { registerStoreRoutes } from "./store/routes.ts";
import { registerAdminRoutes } from "./admin/routes.ts";
import { passOnPlacedNotice, settleLastOrder } from "./store/ownOrder.ts";

export type Handler = (ctx: Ctx, params: Record<string, string>) => Response | Promise<Response>;
export type AppRouter = Router<Ctx>;

export type App = {
  handle(req: Request, info?: { ip?: string }): Promise<Response>;
};

const PUBLIC_DIR = join(import.meta.dirname, "..", "public");
const MIME: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
};

function loadStatic(): Map<string, { body: Uint8Array<ArrayBuffer>; type: string }> {
  const files = new Map<string, { body: Uint8Array<ArrayBuffer>; type: string }>();
  for (const name of readdirSync(PUBLIC_DIR)) {
    const type = MIME[extname(name)];
    if (type) files.set(name, { body: new Uint8Array(readFileSync(join(PUBLIC_DIR, name))), type });
  }
  return files;
}

export function createApp(deps: Deps): App {
  const router: AppRouter = new Router<Ctx>();
  registerStoreRoutes(router, deps);
  registerAdminRoutes(router, deps);
  const staticFiles = loadStatic();
  const baseOrigin = new URL(deps.config.baseUrl).origin;

  async function dispatch(ctx: Ctx): Promise<Response> {
    const { req, url } = ctx;

    if (url.pathname.startsWith("/static/") && (req.method === "GET" || req.method === "HEAD")) {
      const file = staticFiles.get(url.pathname.slice("/static/".length));
      if (!file) throw new HttpError(404, "Page not found.");
      return new Response(req.method === "HEAD" ? null : file.body, {
        headers: { "content-type": file.type, "cache-control": "public, max-age=3600" },
      });
    }

    if (req.method !== "GET" && req.method !== "HEAD" && !isSameOrigin(req, baseOrigin)) {
      // Webhooks come from the payment service, not from a browser.
      if (!url.pathname.startsWith("/webhooks/")) throw new HttpError(403, "This form came from another site.");
    }

    const found = router.match(req.method, url.pathname);
    if (found === null) throw new HttpError(404, "Page not found.");
    if (found === "method-not-allowed") throw new HttpError(405, "Method not allowed.");
    // The customer can pay and close the tab before the thank-you page. Every page that
    // shows or changes the basket checks first if the last checkout is placed.
    if (usesBasket(url.pathname)) settleLastOrder(ctx);
    const res = await found.handler(ctx, found.params);
    passOnPlacedNotice(ctx, res);
    return res;
  }

  return {
    async handle(req, info = {}) {
      const url = new URL(req.url);
      const ctx: Ctx = {
        req,
        url,
        ip: info.ip ?? "unknown",
        cookies: parseCookies(req.headers.get("cookie")),
        deps,
        setCookies: [],
        admin: null,
        placedOrder: null,
        placedNotice: null,
      };
      let res: Response;
      try {
        res = await dispatch(ctx);
      } catch (err) {
        if (err instanceof HttpError) {
          res = htmlResponse(errorPage(ctx, err.status, err.message), err.status);
        } else {
          deps.log.error(`${req.method} ${url.pathname} failed`, errorInfo(err));
          res = htmlResponse(errorPage(ctx, 500, "Something went wrong on our side. Please try again."), 500);
        }
      }
      return finish(res, ctx, deps);
    },
  };
}

/**
 * Store pages and basket forms. Not the back office, webhooks, or photos.
 * Not an order's own pages: the thank-you page empties the basket itself.
 */
function usesBasket(path: string): boolean {
  return !/^\/(admin|webhooks|images|order)(\/|$)/.test(path);
}

function isSameOrigin(req: Request, baseOrigin: string): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true; // Old browsers and tools. Cookies are SameSite=Lax and admin forms carry a CSRF token.
  if (origin === baseOrigin) return true;
  const host = req.headers.get("host");
  try {
    return host !== null && new URL(origin).host === host;
  } catch {
    return false;
  }
}

function finish(res: Response, ctx: Ctx, deps: Deps): Response {
  const headers = new Headers(res.headers);
  for (const c of ctx.setCookies) headers.append("set-cookie", c);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "same-origin");
  headers.set("x-frame-options", "DENY");
  if (!headers.has("content-security-policy")) {
    headers.set(
      "content-security-policy",
      [
        "default-src 'self'",
        "img-src 'self' data:",
        "style-src 'self'",
        "script-src 'self'",
        // Chrome checks form redirects too, and checkout redirects to Stripe.
        "form-action 'self' https://checkout.stripe.com",
        "frame-ancestors 'none'",
        "base-uri 'none'",
      ].join("; "),
    );
  }
  if (deps.config.production) headers.set("strict-transport-security", "max-age=31536000");
  if (ctx.url.pathname.startsWith("/admin") && !headers.has("cache-control")) headers.set("cache-control", "no-store");
  return new Response(ctx.req.method === "HEAD" ? null : res.body, { status: res.status, headers });
}
