import type { AppRouter } from "../app.ts";
import { html } from "../lib/html.ts";
import { formString, htmlResponse, redirect } from "../lib/http.ts";
import { centsToInput, parseMoney } from "../lib/money.ts";
import { getShipping, setShipping } from "../settings.ts";
import { adminPage, csrfField } from "../views/layout.ts";
import { guarded, type AdminCtx } from "./guard.ts";

function settingsPage(ctx: AdminCtx, values: { rate: string; freeFrom: string }, errors: string[] = [], status = 200): Response {
  const notice = ctx.url.searchParams.get("msg") === "saved" ? "Saved. The store uses the new prices now." : null;
  const body = html`<h1>Shipping</h1>
${errors.length > 0 ? html`<div class="error" role="alert"><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>` : ""}
<form method="post" action="/admin/settings" class="panel narrow">
  ${csrfField(ctx)}
  <p>One parcel, one price, anywhere in ${ctx.deps.config.country}.</p>
  <label for="rate">Shipping price (${ctx.deps.config.currency})</label>
  <input type="text" inputmode="decimal" id="rate" name="rate" value="${values.rate}" required>
  <label for="freeFrom">Free shipping from (${ctx.deps.config.currency}) <span class="hint">(leave empty: never free)</span></label>
  <input type="text" inputmode="decimal" id="freeFrom" name="freeFrom" value="${values.freeFrom}">
  <div class="actions"><button>Save</button></div>
</form>`;
  return htmlResponse(adminPage(ctx, { title: "Shipping", body, notice }), status);
}

export function registerSettingsRoutes(router: AppRouter): void {
  router.get(
    "/admin/settings",
    guarded((ctx) => {
      const s = getShipping(ctx.deps.db);
      return settingsPage(ctx, {
        rate: centsToInput(s.rateCents),
        freeFrom: s.freeFromCents === null ? "" : centsToInput(s.freeFromCents),
      });
    }),
  );

  router.post(
    "/admin/settings",
    guarded((ctx, _p, form) => {
      const values = { rate: formString(form!, "rate"), freeFrom: formString(form!, "freeFrom") };
      const errors: string[] = [];
      const rate = parseMoney(values.rate);
      if (rate === null) errors.push("The shipping price must be a number like 4.90 (0 is fine).");
      const freeFrom = values.freeFrom === "" ? null : parseMoney(values.freeFrom);
      if (values.freeFrom !== "" && freeFrom === null) errors.push("Free shipping from must be a number like 50, or empty.");
      if (errors.length > 0) return settingsPage(ctx, values, errors, 422);
      setShipping(ctx.deps.db, { rateCents: rate!, freeFromCents: freeFrom });
      ctx.deps.log.info(`Shipping changed by ${ctx.admin.email}: ${values.rate}, free from ${values.freeFrom || "never"}`);
      return redirect("/admin/settings?msg=saved");
    }),
  );
}
