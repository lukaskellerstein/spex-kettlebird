import type { AppRouter } from "../app.ts";
import type { Deps } from "../context.ts";
import { html } from "../lib/html.ts";
import { htmlResponse } from "../lib/http.ts";
import { storePage } from "../views/layout.ts";

export function registerStoreRoutes(router: AppRouter, _deps: Deps): void {
  router.get("/", (ctx) =>
    htmlResponse(storePage(ctx, { title: ctx.deps.config.shopName, body: html`<h1>Welcome</h1>` })),
  );
}
