import type { PricedBasket, PricedLine } from './basket.ts';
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

function photo(product: Product, alt: string): SafeHtml {
  return html`<img src="/photos/${encodeURIComponent(product.photo)}" alt="${alt}" width="400" height="400" loading="lazy">`;
}

function addToBasket(product: Product, inBasket: number): SafeHtml {
  if (!isInStock(product)) return html``;
  const note = inBasket > 0 ? html`<a class="in-basket" href="/basket">${inBasket} in your basket</a>` : '';
  const action =
    inBasket < product.stock
      ? html`<form method="post" action="/basket/add">
      <input type="hidden" name="product" value="${product.id}">
      <button type="submit" aria-label="Add to basket: ${product.name}">Add to basket</button>
    </form>`
      : html`<span class="all-in">That is all we have.</span>`;
  return html`<div class="add">
    ${note}
    ${action}
  </div>`;
}

function productCard(product: Product, inBasket: number, formatPrice: Format): SafeHtml {
  const inStock = isInStock(product);
  return html`<li class="product${inStock ? '' : ' out-of-stock'}" id="product-${product.id}">
  ${photo(product, product.name)}
  <h3>${product.name}</h3>
  <p class="description">${product.description}</p>
  <p class="buy">
    <span class="price">${formatPrice(product.priceCents)}</span>
    <span class="stock ${inStock ? 'in' : 'out'}">${inStock ? 'In stock' : 'Out of stock'}</span>
  </p>
  ${addToBasket(product, inBasket)}
</li>`;
}

function groupSection(group: Group, inBasket: ReadonlyMap<number, number>, formatPrice: Format): SafeHtml {
  return html`<section class="group" id="${group.kind}" aria-labelledby="${group.kind}-title">
  <h2 id="${group.kind}-title">${group.title}</h2>
  <ul class="products">
    ${group.products.map((product) => productCard(product, inBasket.get(product.id) ?? 0, formatPrice))}
  </ul>
</section>`;
}

function basketLink(count: number): SafeHtml {
  return html`<p class="basket-bar"><a class="basket-link" href="/basket">Basket${count > 0 ? ` (${count})` : ''}</a></p>`;
}

export function catalogPage(groups: readonly Group[], basket: PricedBasket, formatPrice: Format): string {
  const inBasket = new Map(basket.lines.map((line) => [line.product.id, line.available]));
  const nav = groups.length
    ? html`<nav aria-label="Kinds of tea">
    <ul>${groups.map((g) => html`<li><a href="#${g.kind}">${g.title}</a></li>`)}</ul>
  </nav>`
    : '';
  const content = groups.length
    ? groups.map((group) => groupSection(group, inBasket, formatPrice))
    : html`<p class="empty">There is nothing in the store yet. Please come back soon.</p>`;

  return layout(
    `${store.name} — loose-leaf tea, teapots and cups`,
    html`<header class="site-header">
  ${basketLink(basket.count)}
  <h1>${store.name}</h1>
  <p class="tagline">Loose-leaf tea, and a few teapots and cups, from a small family business.</p>
  ${nav}
</header>
<main>
  ${content}
</main>`,
  );
}

function lineNote(line: PricedLine): string {
  if (line.available === 0) return 'Out of stock now. The total does not count it.';
  if (line.available < line.quantity) return `We have only ${line.available}, so the total counts ${line.available}.`;
  return '';
}

function basketLine(line: PricedLine, formatPrice: Format): SafeHtml {
  const { product, available } = line;
  const note = lineNote(line);
  const amount =
    available > 0
      ? html`<form class="amount" method="post" action="/basket/set">
      <input type="hidden" name="product" value="${product.id}">
      <label for="amount-${product.id}">Amount</label>
      <input id="amount-${product.id}" type="number" name="quantity" value="${available}" min="1" max="${product.stock}" step="1" inputmode="numeric" required aria-label="Amount of ${product.name}">
      <button type="submit" aria-label="Update: ${product.name}">Update</button>
    </form>
    <p class="line-total">${formatPrice(line.lineTotal)}</p>`
      : '';
  return html`<li class="line${available === 0 ? ' out-of-stock' : ''}">
    ${photo(product, '')}
    <div class="line-main">
      <h2>${product.name}</h2>
      <p class="unit-price">${formatPrice(product.priceCents)} each</p>
      ${note ? html`<p class="line-note">${note}</p>` : ''}
    </div>
    ${amount}
    <form class="remove" method="post" action="/basket/remove">
      <input type="hidden" name="product" value="${product.id}">
      <button type="submit" class="quiet" aria-label="Remove: ${product.name}">Remove</button>
    </form>
  </li>`;
}

export function basketPage(basket: PricedBasket, formatPrice: Format): string {
  const content = basket.lines.length
    ? html`<ul class="lines">
    ${basket.lines.map((line) => basketLine(line, formatPrice))}
  </ul>
  <p class="total">Total <strong>${formatPrice(basket.total)}</strong></p>
  <p class="total-note">Shipping is not in this total.</p>`
    : html`<p class="empty">Your basket is empty.</p>`;

  return layout(
    `Your basket — ${store.name}`,
    html`<header class="site-header small">
  <p class="brand"><a href="/">${store.name}</a></p>
</header>
<main class="basket">
  <h1>Your basket</h1>
  ${content}
  <p class="back"><a href="/">Back to the store</a></p>
</main>`,
  );
}

/** A short page for a request that did not work, with a way back. */
export function messagePage(message: string): string {
  return layout(
    `That did not work — ${store.name}`,
    html`<main class="not-found">
  <h1>That did not work</h1>
  <p>${message}</p>
  <p><a href="/">Go to the store</a></p>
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
