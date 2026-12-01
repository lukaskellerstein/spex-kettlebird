import type { Ctx } from "../context.ts";
import { html, type SafeHtml } from "../lib/html.ts";
import { formatMoney } from "../lib/money.ts";
import { KINDS } from "../catalog.ts";
import { basketItemCount } from "../store/basket.ts";
import { getVatMode, LEGAL_PAGES, vatNote } from "../legal.ts";
import { trackingLink } from "../orders.ts";

export function money(ctx: Ctx, cents: number): string {
  return formatMoney(cents, { currency: ctx.deps.config.currency, locale: ctx.deps.config.locale });
}

/** The carrier's tracking: a link to follow the parcel, or the tracking number. */
export function trackingHtml(tracking: string, linkText?: string): SafeHtml {
  const link = trackingLink(tracking);
  return link
    ? html`<a class="tracking" href="${link}" target="_blank" rel="noopener noreferrer">${linkText ?? link}</a>`
    : html`<strong class="tracking">${tracking}</strong>`;
}

/** The VAT sentence under prices, or nothing when the owners have not chosen yet. */
export function vatLine(ctx: Ctx): SafeHtml {
  const note = vatNote(getVatMode(ctx.deps.db));
  return note ? html`<p class="hint vat">${note}</p>` : html``;
}

type PageOpts = { title: string; body: SafeHtml; notice?: string | null; error?: string | null };

function head(ctx: Ctx, title: string): SafeHtml {
  const shop = ctx.deps.config.shopName;
  return html`<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title === shop ? shop : `${title} · ${shop}`}</title>
<link rel="stylesheet" href="/static/style.css">
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
</head>`;
}

function messages(opts: PageOpts): SafeHtml {
  return html`${opts.notice ? html`<p class="notice" role="status">${opts.notice}</p>` : ""}${
    opts.error ? html`<p class="error" role="alert">${opts.error}</p>` : ""
  }`;
}

/** The customer paid but never saw the thank-you page. Now their basket changed, so tell them why. */
function placedNotice(ctx: Ctx): SafeHtml {
  const o = ctx.placedNotice;
  if (!o) return html``;
  return html`<p class="notice" role="status">Thank you! Your order ${o.number} is placed, so its items are no longer in your basket. <a href="/order/${o.token}">See your order</a></p>`;
}

export function storePage(ctx: Ctx, opts: PageOpts): SafeHtml {
  const { config } = ctx.deps;
  const count = basketItemCount(ctx);
  return html`<html lang="en">
${head(ctx, opts.title)}
<body class="store">
${config.payment.provider === "fake" ? html`<div class="test-banner">Test mode: no real payments are taken.</div>` : ""}
<header class="site-header">
  <a class="brand" href="/">${config.shopName}</a>
  <nav class="kinds">${KINDS.map((k) => html`<a href="/#${k.id}">${k.name}</a>`)}</nav>
  <a class="basket-link" href="/basket">Basket${count > 0 ? html` <span class="count">${count}</span>` : ""}</a>
</header>
<main>
${placedNotice(ctx)}
${messages(opts)}
${opts.body}
</main>
<footer class="site-footer">
  <p>${config.shopName} · Loose-leaf tea, teapots and cups · We ship within ${config.country}.</p>
  ${vatLine(ctx)}
  <nav class="legal-links">${LEGAL_PAGES.map((p) => html`<a href="${p.path}">${p.title}</a>`)}</nav>
</footer>
</body>
</html>`;
}

export function adminPage(ctx: Ctx, opts: PageOpts): SafeHtml {
  const admin = ctx.admin;
  return html`<html lang="en">
${head(ctx, opts.title)}
<body class="admin">
<header class="site-header admin-header">
  <a class="brand" href="/admin">${ctx.deps.config.shopName} · Back office</a>
  ${
    admin
      ? html`<nav>
    <a href="/admin">Orders</a>
    <a href="/admin/products">Products</a>
    <a href="/admin/settings">Shipping</a>
    <a href="/admin/legal">Legal</a>
    <a href="/admin/account">Account</a>
    <a href="/" target="_blank" rel="noopener">View store</a>
  </nav>
  <form method="post" action="/admin/logout" class="inline">
    <input type="hidden" name="_csrf" value="${admin.csrfToken}">
    <button class="link">Log out ${admin.name}</button>
  </form>`
      : ""
  }
</header>
<main>
${messages(opts)}
${opts.body}
</main>
<script src="/static/admin.js"></script>
</body>
</html>`;
}

export function errorPage(ctx: Ctx, status: number, message: string): SafeHtml {
  const body = html`<section class="narrow">
  <h1>${status === 404 ? "Not found" : "Sorry"}</h1>
  <p>${message}</p>
  <p><a href="${ctx.url.pathname.startsWith("/admin") ? "/admin" : "/"}">Go to the start page</a></p>
</section>`;
  const opts = { title: status === 404 ? "Not found" : "Error", body };
  return ctx.url.pathname.startsWith("/admin") ? adminPage(ctx, opts) : storePage(ctx, opts);
}

/** A hidden CSRF field for back office forms. */
export function csrfField(ctx: Ctx): SafeHtml {
  return html`<input type="hidden" name="_csrf" value="${ctx.admin?.csrfToken ?? ""}">`;
}
