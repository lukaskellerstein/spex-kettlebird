import type { Category } from '../catalog.ts';
import { type Html, html } from '../html.ts';

/** Changes on every start, so browsers fetch new CSS and JS after an update. */
export const ASSET_VERSION = Date.now().toString(36);

function head(title: string, shopName: string): Html {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title ? `${title} · ${shopName}` : shopName}</title>
<link rel="stylesheet" href="/static/style.css?v=${ASSET_VERSION}">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
</head>`;
}

export interface StoreLayout {
  shopName: string;
  title: string;
  categories: Category[];
  basketCount: number;
  countryName: string;
  body: Html;
}

export function storeLayout(o: StoreLayout): Html {
  return html`${head(o.title, o.shopName)}
<body class="store">
<header class="site">
  <div class="wrap bar">
    <a class="brand" href="/">${o.shopName}</a>
    <nav class="cats">${o.categories.map((c) => html`<a href="/#${c.slug}">${c.name}</a>`)}</nav>
    <a class="basket-link" href="/basket">Basket${o.basketCount ? html` <span class="count">${o.basketCount}</span>` : ''}</a>
  </div>
</header>
<main class="wrap">
${o.body}
</main>
<footer class="site">
  <div class="wrap">
    <p>Prices include VAT. We ship only within ${o.countryName}.</p>
    <p><a href="/info">About us, shipping and returns</a></p>
  </div>
</footer>
</body>
</html>`;
}

export interface AdminLayout {
  shopName: string;
  title: string;
  /** Null on the login page. */
  csrf: string | null;
  userEmail?: string;
  toShip?: number;
  body: Html;
}

export function adminLayout(o: AdminLayout): Html {
  return html`${head(o.title, `${o.shopName} back office`)}
<body class="admin">
<header class="site">
  <div class="wrap bar">
    <a class="brand" href="/admin">${o.shopName} <small>back office</small></a>
    ${o.csrf
      ? html`<nav class="admin-nav">
      <a href="/admin/orders">Orders${o.toShip ? html` <span class="count">${o.toShip}</span>` : ''}</a>
      <a href="/admin/products">Products</a>
      <a href="/admin/categories">Categories</a>
      <a href="/admin/settings">Settings</a>
      <a href="/" target="_blank" rel="noopener">View store</a>
    </nav>
    <form method="post" action="/admin/logout" class="logout">
      <input type="hidden" name="_csrf" value="${o.csrf}">
      <span class="muted">${o.userEmail}</span> <button class="link">Log out</button>
    </form>`
      : ''}
  </div>
</header>
<main class="wrap">
${o.body}
</main>
<script src="/static/admin.js?v=${ASSET_VERSION}" defer></script>
</body>
</html>`;
}

/** A hidden CSRF field for back office forms. */
export function csrfField(csrf: string): Html {
  return html`<input type="hidden" name="_csrf" value="${csrf}">`;
}

export function notice(messages: string[], kind: 'info' | 'error' = 'info'): Html {
  if (!messages.length) return html``;
  return html`<div class="notice ${kind}">${messages.map((m) => html`<p>${m}</p>`)}</div>`;
}
