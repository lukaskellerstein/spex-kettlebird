import { isShortOfStock, type PricedBasket, type PricedLine } from './basket.ts';
import { isInStock, type Group, type Product } from './catalog.ts';
import { shipping, store } from './config.ts';
import { html, type SafeHtml } from './html.ts';
import {
  CUSTOMER_FIELDS,
  hasErrors,
  type Customer,
  type CustomerErrors,
  type CustomerField,
  type Order,
  type OrderTotals,
} from './orders.ts';

type Format = (hundredths: number) => string;

function layout(title: string, body: SafeHtml, head: SafeHtml | '' = ''): string {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/styles.css">
${head}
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

/** The store name at the top of the basket, checkout and order pages. */
function smallHeader(): SafeHtml {
  return html`<header class="site-header small">
  <p class="brand"><a href="/">${store.name}</a></p>
</header>`;
}

/** What the checkout says when it sends a basket back, and what the basket page says before. */
export const SHORT_OF_STOCK =
  'We cannot take this order yet. Some items are out of stock now, or we have fewer than you want. ' +
  'Change or remove the marked items, then check out.';

export function basketPage(basket: PricedBasket, formatPrice: Format): string {
  const short = isShortOfStock(basket);
  const content = basket.lines.length
    ? html`${short ? html`<p class="notice" role="alert">${SHORT_OF_STOCK}</p>` : ''}
  <ul class="lines">
    ${basket.lines.map((line) => basketLine(line, formatPrice))}
  </ul>
  <p class="total">Total <strong>${formatPrice(basket.total)}</strong></p>
  <p class="total-note">Shipping is not in this total. It is ${formatPrice(shipping.flatCents)} for the whole order.</p>
  ${short ? '' : html`<p class="next"><a class="button" href="/checkout">Check out</a></p>`}`
    : html`<p class="empty">Your basket is empty.</p>`;

  return layout(
    `Your basket — ${store.name}`,
    html`${smallHeader()}
<main class="basket">
  <h1>Your basket</h1>
  ${content}
  <p class="back"><a href="/">Back to the store</a></p>
</main>`,
  );
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

/** "CZ" → "Czechia". */
function countryName(code: string): string {
  return regionNames.of(code) ?? code;
}

type SummaryLine = { name: string; quantity: number; lineTotal: number };

/** The items of an order, then the items total, shipping and the total. */
function orderSummary(lines: readonly SummaryLine[], totals: OrderTotals, formatPrice: Format): SafeHtml {
  return html`<ul class="summary">
    ${lines.map(
      (line) => html`<li><span class="what">${line.quantity} × ${line.name}</span> <span class="sum">${formatPrice(line.lineTotal)}</span></li>`,
    )}
  </ul>
  <dl class="sums">
    <div><dt>Items</dt><dd>${formatPrice(totals.items)}</dd></div>
    <div><dt>Shipping</dt><dd>${formatPrice(totals.shipping)}</dd></div>
    <div class="grand"><dt>Total</dt><dd>${formatPrice(totals.total)}</dd></div>
  </dl>`;
}

type FieldLook = { label: string; type: 'text' | 'email'; autocomplete: string; inputmode?: string; hint?: string };

const FIELD_LOOKS: Record<CustomerField, FieldLook> = {
  name: { label: 'Your name', type: 'text', autocomplete: 'name' },
  email: { label: 'Email', type: 'email', autocomplete: 'email' },
  street: { label: 'Street and house number', type: 'text', autocomplete: 'address-line1' },
  city: { label: 'Town or city', type: 'text', autocomplete: 'address-level2' },
  postalCode: {
    label: 'Postal code',
    type: 'text',
    autocomplete: 'postal-code',
    inputmode: 'numeric',
    hint: '5 digits, for example 110 00',
  },
};

function formField(field: CustomerField, maxLength: number, value: string, error: string | undefined): SafeHtml {
  const look = FIELD_LOOKS[field];
  const id = `field-${field}`;
  const describedBy = [look.hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  return html`<div class="field${error ? ' has-error' : ''}">
      <label for="${id}">${look.label}</label>
      ${look.hint ? html`<span class="hint" id="${id}-hint">${look.hint}</span>` : ''}
      <input id="${id}" name="${field}" type="${look.type}" value="${value}" maxlength="${maxLength}" autocomplete="${look.autocomplete}"${look.inputmode ? html` inputmode="${look.inputmode}"` : ''} required${describedBy ? html` aria-describedby="${describedBy}"` : ''}${error ? html` aria-invalid="true"` : ''}>
      ${error ? html`<span class="field-error" id="${id}-error">${error}</span>` : ''}
    </div>`;
}

export type CheckoutForm = {
  values: Customer;
  errors: CustomerErrors;
  /** True when the total is not the one the visitor saw: the basket or a price changed. */
  changed?: boolean;
};

export const EMPTY_CHECKOUT_FORM: CheckoutForm = {
  values: { name: '', email: '', street: '', city: '', postalCode: '' },
  errors: {},
};

/** The checkout: what is in the order, what it costs, and where we send it. */
export function checkoutPage(basket: PricedBasket, totals: OrderTotals, form: CheckoutForm, formatPrice: Format): string {
  const country = countryName(store.country);
  const lines = basket.lines.map((line) => ({ name: line.product.name, quantity: line.available, lineTotal: line.lineTotal }));
  const notices = [
    form.changed
      ? 'Your basket or our prices changed since you opened this page. Please check the order again, then place it.'
      : '',
    hasErrors(form.errors) ? 'Please check the marked fields.' : '',
  ].filter(Boolean);

  return layout(
    `Check out — ${store.name}`,
    html`${smallHeader()}
<main class="checkout">
  <h1>Check out</h1>
  ${notices.map((notice) => html`<p class="notice" role="alert">${notice}</p>`)}
  <section class="order-summary" aria-labelledby="summary-title">
    <h2 id="summary-title">Your order</h2>
    ${orderSummary(lines, totals, formatPrice)}
    <p class="change"><a href="/basket">Change the basket</a></p>
  </section>
  <form class="address-form" method="post" action="/checkout" aria-labelledby="address-title">
    <h2 id="address-title">Where do we send it?</h2>
    <p class="form-note">You do not need an account. We ship only inside ${country}.</p>
    ${CUSTOMER_FIELDS.map(({ field, maxLength }) => formField(field, maxLength, form.values[field], form.errors[field]))}
    <div class="field">
      <span class="label">Country</span>
      <span class="fixed">${country}</span>
    </div>
    <input type="hidden" name="total" value="${totals.total}">
    <button type="submit">Place order</button>
  </form>
</main>`,
  );
}

/** The page the visitor sees after the order. Its address holds the order token. */
export function orderPage(order: Order, formatPrice: Format): string {
  const { customer } = order;
  const lines = order.lines.map((line) => ({
    name: line.name,
    quantity: line.quantity,
    lineTotal: line.priceCents * line.quantity,
  }));
  const totals = { items: order.itemsCents, shipping: order.shippingCents, total: order.totalCents };

  return layout(
    `Order ${order.id} — ${store.name}`,
    html`${smallHeader()}
<main class="order">
  <h1>Thank you for your order</h1>
  <p class="order-number">Order number <strong>${order.id}</strong></p>
  <p>We have your order. Keep the link to this page if you want to see the order again.</p>
  <section aria-labelledby="items-title">
    <h2 id="items-title">What you ordered</h2>
    ${orderSummary(lines, totals, formatPrice)}
  </section>
  <section aria-labelledby="send-to-title">
    <h2 id="send-to-title">We send it to</h2>
    <address>${customer.name}<br>${customer.street}<br>${customer.postalCode} ${customer.city}<br>${countryName(order.country)}</address>
    <p class="email">Email: ${customer.email}</p>
  </section>
  <p class="back"><a href="/">Back to the store</a></p>
</main>`,
    // The link is the only key to this page, so search engines must not keep it.
    html`<meta name="robots" content="noindex">`,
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
