import type { AppRouter } from "../app.ts";
import type { Ctx } from "../context.ts";
import {
  changePassword,
  getSession,
  listUsers,
  login,
  LoginLimiter,
  logout,
  passwordChecksBusy,
  SESSION_COOKIE,
  SESSION_DAYS,
  MIN_PASSWORD_LENGTH,
} from "../auth.ts";
import { html } from "../lib/html.ts";
import { formString, htmlResponse, readForm, redirect, serializeCookie } from "../lib/http.ts";
import { adminPage, csrfField } from "../views/layout.ts";
import { guarded, safeNext } from "./guard.ts";

function loginPage(ctx: Ctx, opts: { email?: string; error?: string | null; status?: number } = {}): Response {
  const next = safeNext(ctx.url.searchParams.get("next"));
  const body = html`<section class="narrow panel">
  <h1>Log in</h1>
  <form method="post" action="/admin/login?next=${encodeURIComponent(next)}">
    <label for="email">Email</label>
    <input type="email" id="email" name="email" value="${opts.email ?? ""}" autocomplete="username" required autofocus>
    <label for="password">Password</label>
    <input type="password" id="password" name="password" autocomplete="current-password" required>
    <div class="actions"><button>Log in</button></div>
  </form>
</section>`;
  return htmlResponse(adminPage(ctx, { title: "Log in", body, error: opts.error }), opts.status ?? 200);
}

export function registerAuthRoutes(router: AppRouter): void {
  const limiter = new LoginLimiter();

  router.get("/admin/login", (ctx) => {
    if (getSession(ctx.deps.db, ctx.cookies.get(SESSION_COOKIE), ctx.deps.clock())) {
      return redirect(safeNext(ctx.url.searchParams.get("next")));
    }
    return loginPage(ctx);
  });

  router.post("/admin/login", async (ctx) => {
    const now = ctx.deps.clock();
    const form = await readForm(ctx.req);
    const email = formString(form, "email");
    const password = form.get("password");
    if (limiter.blocked(ctx.ip, now.getTime())) {
      ctx.deps.log.warn(`Too many failed logins from ${ctx.ip}`);
      return loginPage(ctx, { email, error: "Too many failed tries. Please wait 15 minutes.", status: 429 });
    }
    if (passwordChecksBusy()) {
      ctx.deps.log.warn(`Login refused, too many password checks wait (from ${ctx.ip})`);
      return loginPage(ctx, { email, error: "Too many logins at the same time. Please try again in a minute.", status: 503 });
    }
    // Count the try now. The password check is slow, and tries that run at the same time must all count.
    limiter.fail(ctx.ip, now.getTime());
    const result = typeof password === "string" ? await login(ctx.deps.db, email, password, now) : null;
    if (!result) {
      ctx.deps.log.warn(`Failed login for "${email}" from ${ctx.ip}`);
      return loginPage(ctx, { email, error: "The email or the password is wrong.", status: 401 });
    }
    limiter.succeed(ctx.ip);
    ctx.setCookies.push(
      serializeCookie(SESSION_COOKIE, result.token, {
        maxAgeSeconds: SESSION_DAYS * 24 * 3600,
        secure: ctx.deps.config.production,
        sameSite: "Lax",
      }),
    );
    ctx.deps.log.info(`Login: ${email}`);
    return redirect(safeNext(ctx.url.searchParams.get("next")));
  });

  router.post(
    "/admin/logout",
    guarded((ctx) => {
      logout(ctx.deps.db, ctx.admin.sessionId);
      ctx.setCookies.push(serializeCookie(SESSION_COOKIE, "", { maxAgeSeconds: 0, secure: ctx.deps.config.production }));
      return redirect("/admin/login");
    }),
  );

  const accountPage = (ctx: Ctx & { admin: NonNullable<Ctx["admin"]> }, msg: { notice?: string; error?: string } = {}, status = 200) => {
    const users = listUsers(ctx.deps.db);
    const body = html`<h1>Account</h1>
<div class="two-col">
<form method="post" action="/admin/account/password" class="panel">
  ${csrfField(ctx)}
  <h2>Change your password</h2>
  <label for="current">Current password</label>
  <input type="password" id="current" name="current" autocomplete="current-password" required>
  <label for="next">New password <span class="hint">(at least ${MIN_PASSWORD_LENGTH} characters)</span></label>
  <input type="password" id="next" name="next" autocomplete="new-password" minlength="${MIN_PASSWORD_LENGTH}" required>
  <label for="repeat">New password again</label>
  <input type="password" id="repeat" name="repeat" autocomplete="new-password" required>
  <div class="actions"><button>Change password</button></div>
</form>
<div class="panel">
  <h2>Who can log in</h2>
  <ul>${users.map((u) => html`<li>${u.name} · ${u.email}</li>`)}</ul>
  <p class="hint">To add a person or to reset a forgotten password, run <code>npm run user:add</code> or <code>npm run user:password</code> on the server. See the README.</p>
</div>
</div>`;
    return htmlResponse(adminPage(ctx, { title: "Account", body, notice: msg.notice, error: msg.error }), status);
  };

  router.get(
    "/admin/account",
    guarded((ctx) => accountPage(ctx, ctx.url.searchParams.get("msg") === "changed" ? { notice: "Your password is changed." } : {})),
  );

  router.post(
    "/admin/account/password",
    guarded(async (ctx, _p, form) => {
      const current = String(form!.get("current") ?? "");
      const next = String(form!.get("next") ?? "");
      if (next !== String(form!.get("repeat") ?? "")) return accountPage(ctx, { error: "The two new passwords are not the same." }, 422);
      const problem = await changePassword(ctx.deps.db, ctx.admin.userId, current, next);
      if (problem) return accountPage(ctx, { error: problem }, 422);
      return redirect("/admin/account?msg=changed");
    }),
  );
}
