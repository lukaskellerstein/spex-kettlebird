import { isInStock, type Group, type Product } from './catalog.ts';
import { store } from './config.ts';
import { html, type SafeHtml } from './html.ts';

type Format = (hundredths: number) => string;

function layout(title: string, body: SafeHtml): string {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/styles.css">
</head>
<body>
${body}
</body>
</html>
`.value;
}

function productCard(product: Product, formatPrice: Format): SafeHtml {
  const inStock = isInStock(product);
  return html`<li class="product${inStock ? '' : ' out-of-stock'}">
  <img src="/photos/${encodeURIComponent(product.photo)}" alt="${product.name}" width="400" height="400" loading="lazy">
  <h3>${product.name}</h3>
  <p class="description">${product.description}</p>
  <p class="buy">
    <span class="price">${formatPrice(product.priceCents)}</span>
    <span class="stock ${inStock ? 'in' : 'out'}">${inStock ? 'In stock' : 'Out of stock'}</span>
  </p>
</li>`;
}

function groupSection(group: Group, formatPrice: Format): SafeHtml {
  return html`<section class="group" id="${group.kind}" aria-labelledby="${group.kind}-title">
  <h2 id="${group.kind}-title">${group.title}</h2>
  <ul class="products">
    ${group.products.map((product) => productCard(product, formatPrice))}
  </ul>
</section>`;
}

export function catalogPage(groups: readonly Group[], formatPrice: Format): string {
  const nav = groups.length
    ? html`<nav aria-label="Kinds of tea">
    <ul>${groups.map((g) => html`<li><a href="#${g.kind}">${g.title}</a></li>`)}</ul>
  </nav>`
    : '';
  const content = groups.length
    ? groups.map((group) => groupSection(group, formatPrice))
    : html`<p class="empty">There is nothing in the store yet. Please come back soon.</p>`;

  return layout(
    `${store.name} — loose-leaf tea, teapots and cups`,
    html`<header class="site-header">
  <h1>${store.name}</h1>
  <p class="tagline">Loose-leaf tea, and a few teapots and cups, from a small family business.</p>
  ${nav}
</header>
<main>
  ${content}
</main>`,
  );
}

export function notFoundPage(): string {
  return layout(
    `Page not found — ${store.name}`,
    html`<main class="not-found">
  <h1>Page not found</h1>
  <p><a href="/">Go to the store</a></p>
</main>`,
  );
}
