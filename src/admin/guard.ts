import { timingSafeEqual } from "node:crypto";
import type { AdminSession, Ctx } from "../context.ts";
import { getSession, SESSION_COOKIE } from "../auth.ts";
import { HttpError, readForm, redirect } from "../lib/http.ts";
import type { Params } from "../lib/router.ts";

export type AdminCtx = Ctx & { admin: AdminSession };

export type AdminHandler = (ctx: AdminCtx, params: Params, form: FormData | null) => Response | Promise<Response>;

function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Only for logged-in users. A GET without a session goes to the login page.
 * Every POST must carry the session's CSRF token in the _csrf field.
 */
export function guarded(handler: AdminHandler): (ctx: Ctx, params: Params) => Promise<Response> {
  return async (ctx, params) => {
    const session = getSession(ctx.deps.db, ctx.cookies.get(SESSION_COOKIE), ctx.deps.clock());
    if (!session) {
      if (ctx.req.method === "GET" || ctx.req.method === "HEAD") {
        const next = ctx.url.pathname + ctx.url.search;
        return redirect(`/admin/login?next=${encodeURIComponent(next)}`);
      }
      throw new HttpError(403, "Your session has ended. Please log in again.");
    }
    ctx.admin = session;
    let form: FormData | null = null;
    if (ctx.req.method === "POST") {
      form = await readForm(ctx.req);
      const token = form.get("_csrf");
      if (typeof token !== "string" || !sameToken(token, session.csrfToken)) {
        throw new HttpError(403, "This form is out of date. Please go back, reload the page, and try again.");
      }
    }
    return handler(ctx as AdminCtx, params, form);
  };
}

/** Only allow a redirect back into the back office. */
export function safeNext(next: string | null): string {
  if (next && next.startsWith("/admin") && !next.startsWith("//") && !next.includes("\\")) return next;
  return "/admin";
}
