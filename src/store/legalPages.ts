import type { AppRouter } from "../app.ts";
import type { Ctx } from "../context.ts";
import { html, richText } from "../lib/html.ts";
import { htmlResponse } from "../lib/http.ts";
import { getLegalText, LEGAL_PAGES, type LegalPage } from "../legal.ts";
import { storePage } from "../views/layout.ts";

function legalPageView(ctx: Ctx, page: LegalPage): Response {
  const text = getLegalText(ctx.deps.db, page.id);
  const body = html`<article class="legal">
<h1>${page.title}</h1>
${text === "" ? html`<p>We are still writing this page. If you have a question, please email us.</p>` : richText(text)}
</article>`;
  return htmlResponse(storePage(ctx, { title: page.title, body }));
}

export function registerLegalRoutes(router: AppRouter): void {
  for (const page of LEGAL_PAGES) router.get(page.path, (ctx) => legalPageView(ctx, page));
}
