import { CATEGORIES } from '../catalog.ts';
import { html, type SafeHtml } from '../http/html.ts';
import { sellerLine } from '../legal.ts';
import type { Seller } from '../seller.ts';
import { shippingRuleText, type ShippingRule } from '../shipping.ts';

export type ShopChrome = {
  shopName: string;
  shopEmail: string;
  basketCount: number;
  shipping: ShippingRule;
  seller: Seller;
  /** Categories that have at least one product on sale; the menu links to them. */
  categories?: string[];
};

function head(title: string): SafeHtml {
  return html`
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    <link rel="stylesheet" href="/static/style.css">
    <link rel="icon" href="/static/favicon.svg" type="image/svg+xml">`;
}

export function shopLayout(title: string, chrome: ShopChrome, body: SafeHtml): SafeHtml {
  const menu = CATEGORIES.filter((c) => !chrome.categories || chrome.categories.includes(c.key));
  return html`<!doctype html>
<html lang="cs">
<head>${head(`${title} – ${chrome.shopName}`)}</head>
<body>
  <header class="site-header">
    <div class="wrap header-row">
      <a class="brand" href="/"><img src="/static/favicon.svg" alt="" width="28" height="28"> ${chrome.shopName}</a>
      <nav class="menu" aria-label="Kategorie">
        ${menu.map((c) => html`<a href="/#${c.key}">${c.label}</a>`)}
      </nav>
      <a class="basket-link" href="/kosik">Košík${chrome.basketCount ? html` <span class="pill">${chrome.basketCount}</span>` : ''}</a>
    </div>
  </header>
  <main class="wrap">${body}</main>
  <footer class="site-footer">
    <div class="wrap">
      <p><strong>${chrome.shopName}</strong> — sypané čaje, konvice a šálky. Rodinný obchod.</p>
      <p>Doručujeme jen v České republice. ${shippingRuleText(chrome.shipping)} Ceny jsou konečné.</p>
      <p>Kontakt: <a href="mailto:${chrome.shopEmail}">${chrome.shopEmail}</a>${chrome.seller.phone ? html`, ${chrome.seller.phone}` : ''}</p>
      <p class="muted">Prodávající: ${sellerLine(chrome.seller)}</p>
      <nav class="legal-links" aria-label="Právní informace">
        <a href="/obchodni-podminky">Obchodní podmínky</a>
        <a href="/ochrana-osobnich-udaju">Ochrana osobních údajů</a>
        <a href="/odstoupeni">Odstoupit od smlouvy zde</a>
      </nav>
    </div>
  </footer>
</body>
</html>`;
}

export type AdminChrome = {
  shopName: string;
  adminName: string | null;
  csrf: string | null;
  active?: 'orders' | 'products' | 'settings' | 'account';
  /** Required seller facts that are still empty. The back office shows a warning. */
  sellerMissing?: string[];
};

export function adminLayout(title: string, chrome: AdminChrome, body: SafeHtml): SafeHtml {
  const link = (key: AdminChrome['active'], href: string, label: string) =>
    html`<a href="${href}" class="${chrome.active === key ? 'active' : ''}">${label}</a>`;
  return html`<!doctype html>
<html lang="cs">
<head>${head(`${title} – správa ${chrome.shopName}`)}</head>
<body class="admin">
  <header class="site-header admin-header">
    <div class="wrap header-row">
      <a class="brand" href="/admin"><img src="/static/favicon.svg" alt="" width="28" height="28"> ${chrome.shopName} <small>správa</small></a>
      ${
        chrome.adminName
          ? html`
        <nav class="menu">
          ${link('orders', '/admin/orders', 'Objednávky')}
          ${link('products', '/admin/products', 'Zboží')}
          ${link('settings', '/admin/settings', 'Údaje obchodu')}
          ${link('account', '/admin/account', 'Účet a záloha')}
          <a href="/" target="_blank" rel="noopener">Obchod ↗</a>
        </nav>
        <form method="post" action="/admin/logout" class="logout">
          <input type="hidden" name="_csrf" value="${chrome.csrf}">
          <span class="muted">${chrome.adminName}</span>
          <button class="link-button">Odhlásit</button>
        </form>`
          : ''
      }
    </div>
  </header>
  <main class="wrap">
    ${
      chrome.adminName && chrome.sellerMissing?.length
        ? html`<div class="notice notice-error" role="alert">
            <strong>Obchod ještě nesmí prodávat naostro.</strong> Chybí ${chrome.sellerMissing.join(', ')}.
            Zákon je chce na webu, v obchodních podmínkách i v e-mailech. <a href="/admin/settings">Doplnit údaje</a>
          </div>`
        : ''
    }
    ${body}
  </main>
</body>
</html>`;
}

export function errorPage(status: number, message: string, shopName: string): SafeHtml {
  const title = status === 404 ? 'Stránka nenalezena' : 'Chyba';
  return html`<!doctype html>
<html lang="cs">
<head>${head(`${title} – ${shopName}`)}</head>
<body>
  <main class="wrap narrow error-page">
    <h1>${title}</h1>
    <p>${message}</p>
    <p><a class="button" href="/">Zpět do obchodu</a></p>
  </main>
</body>
</html>`;
}

export function notice(kind: 'ok' | 'error' | 'info', message: SafeHtml | string | null): SafeHtml {
  if (!message) return html``;
  return html`<div class="notice notice-${kind}" role="status">${message}</div>`;
}

export function errorList(errors: string[]): SafeHtml {
  if (errors.length === 0) return html``;
  return html`<div class="notice notice-error" role="alert"><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>`;
}
