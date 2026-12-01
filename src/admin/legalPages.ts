import type { AppRouter } from "../app.ts";
import type { Ctx } from "../context.ts";
import { transaction } from "../db.ts";
import { html, type SafeHtml } from "../lib/html.ts";
import { formString, htmlResponse, redirect } from "../lib/http.ts";
import {
  getLegalText,
  getVatMode,
  LEGAL_PAGES,
  MAX_LEGAL_TEXT,
  missingLegal,
  setLegalText,
  setVatMode,
  VAT_CHOICES,
  type LegalPageId,
  type VatMode,
} from "../legal.ts";
import { adminPage, csrfField } from "../views/layout.ts";
import { guarded, type AdminCtx } from "./guard.ts";

type Values = { vat: VatMode | null; texts: Record<LegalPageId, string> };

/** A warning for the back office while a legal text or the VAT choice is missing. */
export function legalWarning(ctx: Ctx): SafeHtml {
  const missing = missingLegal(ctx.deps.db);
  if (missing.length === 0) return html``;
  return html`<div class="error" role="alert">
  <strong>Before you go live:</strong> fill in ${missing.join(", ")}. <a href="/admin/legal">Go to Legal</a>
</div>`;
}

function legalForm(ctx: AdminCtx, v: Values, errors: string[] = [], status = 200): Response {
  const notice = ctx.url.searchParams.get("msg") === "saved" ? "Saved. The store shows the new texts now." : null;
  const body = html`<h1>Legal texts</h1>
${errors.length > 0 ? html`<div class="error" role="alert"><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>` : legalWarning(ctx)}
<p class="hint">An online shop must tell customers who runs it, the terms of sale, how to return items, and what happens with their data. The rules differ by country, so please have someone who knows them check your texts.</p>
<form method="post" action="/admin/legal" class="panel">
  ${csrfField(ctx)}
  <fieldset>
    <legend>Prices and VAT</legend>
    ${VAT_CHOICES.map(
      (c) => html`<label class="choice"><input type="radio" name="vat" value="${c.mode}" ${v.vat === c.mode ? "checked" : ""}> ${c.label}</label>`,
    )}
    <p class="hint">The store shows the matching sentence in the basket, at checkout, in the page footer, and in the order email.</p>
  </fieldset>
  <p class="hint">How to write the texts: a blank line starts a new paragraph. A line <code>## Title</code> is a heading. Lines that start with <code>- </code> are a list.</p>
  ${LEGAL_PAGES.map(
    (p) => html`<label for="text_${p.id}">${p.title} <a class="hint" href="${p.path}" target="_blank" rel="noopener">see the page</a></label>
  <p class="hint">${p.hint}</p>
  <textarea class="legal-text" id="text_${p.id}" name="text_${p.id}" rows="12">${v.texts[p.id]}</textarea>`,
  )}
  <div class="actions"><button>Save</button></div>
</form>`;
  return htmlResponse(adminPage(ctx, { title: "Legal texts", body, notice }), status);
}

function currentValues(ctx: Ctx): Values {
  const db = ctx.deps.db;
  const texts = {} as Record<LegalPageId, string>;
  for (const p of LEGAL_PAGES) texts[p.id] = getLegalText(db, p.id);
  return { vat: getVatMode(db), texts };
}

export function registerLegalAdminRoutes(router: AppRouter): void {
  router.get(
    "/admin/legal",
    guarded((ctx) => legalForm(ctx, currentValues(ctx))),
  );

  router.post(
    "/admin/legal",
    guarded((ctx, _p, form) => {
      const db = ctx.deps.db;
      const errors: string[] = [];
      const vatText = formString(form!, "vat");
      const vat = VAT_CHOICES.find((c) => c.mode === vatText)?.mode ?? null;
      if (vatText !== "" && vat === null) errors.push("Please pick one of the VAT choices.");
      const texts = {} as Record<LegalPageId, string>;
      for (const p of LEGAL_PAGES) {
        texts[p.id] = formString(form!, `text_${p.id}`).replace(/\r\n?/g, "\n");
        if (texts[p.id].length > MAX_LEGAL_TEXT) {
          errors.push(`The ${p.title} text is too long: ${texts[p.id].length} characters. The most is ${MAX_LEGAL_TEXT}.`);
        }
      }
      if (errors.length > 0) return legalForm(ctx, { vat: vat ?? getVatMode(db), texts }, errors, 422);

      transaction(db, () => {
        if (vat !== null) setVatMode(db, vat);
        for (const p of LEGAL_PAGES) setLegalText(db, p.id, texts[p.id]);
      });
      ctx.deps.log.info(`Legal texts changed by ${ctx.admin.email}`);
      return redirect("/admin/legal?msg=saved");
    }),
  );
}
