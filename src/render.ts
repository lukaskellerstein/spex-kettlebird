import { itemCount, type Basket, type BasketLine } from './basket.ts';
import { formatPrice, isInStock, type Group, type Product } from './catalog.ts';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text for safe use in HTML element content and quoted attributes. */
export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPES[ch]!);
}

const STYLE = `
  :root { --ink: #2b2a26; --muted: #6b675e; --paper: #faf7f0; --card: #fff; --line: #e6e0d2;
          --accent: #4f6f3a; --ok: #2f6b2f; --no: #9b2c2c; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Georgia, "Times New Roman", serif; color: var(--ink); background: var(--paper); line-height: 1.5; }
  header { padding: 2rem 1.5rem 1rem; text-align: center; border-bottom: 1px solid var(--line); }
  header h1 { margin: 0; font-size: 2.2rem; color: var(--accent); }
  header p { margin: .25rem 0 0; color: var(--muted); }
  nav.top { margin-top: .5rem; }
  nav.top a { color: var(--accent); font-weight: bold; }
  main { max-width: 1100px; margin: 0 auto; padding: 1rem 1.5rem 3rem; }
  section { margin-top: 2rem; }
  section h2 { font-size: 1.6rem; border-bottom: 2px solid var(--accent); padding-bottom: .25rem; }
  ul.products { list-style: none; padding: 0; margin: 0; display: grid; gap: 1.25rem;
                grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
  li.product { background: var(--card); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; display: flex; flex-direction: column; }
  li.product img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; background: #efe9dc; display: block; }
  li.product .body { padding: .75rem 1rem 1rem; display: flex; flex-direction: column; gap: .35rem; flex: 1; }
  li.product h3 { margin: 0; font-size: 1.15rem; }
  li.product p.description { margin: 0; color: var(--muted); font-size: .95rem; flex: 1; }
  li.product .meta { display: flex; justify-content: space-between; align-items: baseline; margin-top: .5rem; }
  .price { font-weight: bold; font-size: 1.1rem; white-space: nowrap; }
  .stock { font-size: .9rem; }
  .stock.in { color: var(--ok); }
  .stock.out { color: var(--no); font-weight: bold; }
  li.product.out-of-stock img { opacity: .6; }
  form.add { margin: .5rem 0 0; display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
  button { font: inherit; padding: .3rem .8rem; border: 1px solid var(--accent); border-radius: 4px;
           background: var(--accent); color: #fff; cursor: pointer; }
  button.secondary { background: var(--card); color: var(--accent); }
  .in-basket { font-size: .9rem; color: var(--muted); }
  table.basket { width: 100%; border-collapse: collapse; background: var(--card); }
  table.basket th, table.basket td { padding: .6rem .75rem; border-bottom: 1px solid var(--line); text-align: left; vertical-align: middle; }
  table.basket .num { text-align: right; white-space: nowrap; }
  table.basket form { display: inline-flex; gap: .4rem; align-items: center; margin: 0; }
  table.basket input[type=number] { width: 4.5rem; font: inherit; padding: .2rem .3rem; }
  table.basket tr.out-of-stock td.name, table.basket tr.out-of-stock td.price { color: var(--muted); }
  .cap { display: block; font-size: .85rem; color: var(--no); }
  p.total { font-size: 1.3rem; text-align: right; margin: 1rem 0 0; }
  p.note { font-size: .9rem; color: var(--muted); text-align: right; margin: 0; }
  footer { text-align: center; color: var(--muted); font-size: .85rem; padding: 2rem 1rem; border-top: 1px solid var(--line); }
`;

function layout(title: string, body: string, basketCount: number): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
  <h1><a href="/" style="color: inherit; text-decoration: none">Kettlebird</a></h1>
  <p>Loose-leaf tea, teapots and cups</p>
  <nav class="top"><a href="/basket" class="basket-link">Basket (${basketCount})</a></nav>
</header>
<main>
${body}
</main>
<footer>Kettlebird — a small family tea business</footer>
</body>
</html>
`;
}

function renderAddForm(product: Product, inBasket: number): string {
  const note = inBasket > 0 ? `<span class="in-basket">In basket: ${inBasket}</span>` : '<span></span>';
  return `
        <form class="add" method="post" action="/basket/add">
          <input type="hidden" name="id" value="${product.id}">
          ${note}
          <button type="submit">Add to basket</button>
        </form>`;
}

function renderProduct(product: Product, basket: Basket): string {
  const inStock = isInStock(product);
  const stockText = inStock ? 'In stock' : 'Out of stock';
  const add = inStock ? renderAddForm(product, basket.get(product.id) ?? 0) : '';
  return `    <li class="product${inStock ? '' : ' out-of-stock'}" id="product-${product.id}" data-product-id="${product.id}">
      <img src="/images/${escapeHtml(encodeURIComponent(product.image))}" alt="${escapeHtml(product.name)}" width="400" height="300" loading="lazy">
      <div class="body">
        <h3>${escapeHtml(product.name)}</h3>
        <p class="description">${escapeHtml(product.description)}</p>
        <div class="meta">
          <span class="price">${escapeHtml(formatPrice(product.priceHalere))}</span>
          <span class="stock ${inStock ? 'in' : 'out'}">${stockText}</span>
        </div>${add}
      </div>
    </li>`;
}

function renderGroup(group: Group, basket: Basket): string {
  const id = `group-${group.kind}`;
  return `<section class="group" data-kind="${escapeHtml(group.kind)}" aria-labelledby="${id}">
  <h2 id="${id}">${escapeHtml(group.label)}</h2>
  <ul class="products">
${group.products.map((p) => renderProduct(p, basket)).join('\n')}
  </ul>
</section>`;
}

/**
 * The home page: every non-empty group in order, with its products.
 * `basket` must already be cleaned against the database (see basketLines).
 */
export function renderCatalogPage(groups: Group[], basket: Basket = new Map()): string {
  const body =
    groups.length === 0
      ? '<p>There are no products yet. Please come back soon.</p>'
      : groups.map((g) => renderGroup(g, basket)).join('\n');
  return layout('Kettlebird — tea, teapots and cups', body, itemCount(basket));
}

export function renderNotFound(basketCount = 0): string {
  return layout(
    'Page not found — Kettlebird',
    '<section><h2>Page not found</h2><p>We could not find that page. <a href="/">Back to the store</a>.</p></section>',
    basketCount,
  );
}

function renderBasketLine(line: BasketLine): string {
  const { product, quantity, inStock, atCap } = line;
  const name = escapeHtml(product.name);
  const amount = inStock
    ? `<form method="post" action="/basket/update">
          <input type="hidden" name="id" value="${product.id}">
          <input type="number" name="quantity" value="${quantity}" min="0" max="${product.stock}" step="1" aria-label="Amount of ${name}">
          <button type="submit" class="secondary">Update</button>
        </form>${atCap ? `\n        <span class="cap">Only ${product.stock} in stock</span>` : ''}`
    : `<span class="amount">${quantity}</span> <span class="stock out">Out of stock</span>`;
  const lineTotal = inStock ? escapeHtml(formatPrice(line.lineTotalHalere)) : '—';
  return `    <tr class="line${inStock ? '' : ' out-of-stock'}" data-product-id="${product.id}">
      <td class="name">${name}</td>
      <td class="num price">${escapeHtml(formatPrice(product.priceHalere))}</td>
      <td class="amount-cell">
        ${amount}
      </td>
      <td>
        <form method="post" action="/basket/remove">
          <input type="hidden" name="id" value="${product.id}">
          <button type="submit" class="secondary" aria-label="Remove ${name}">Remove</button>
        </form>
      </td>
      <td class="num line-total">${lineTotal}</td>
    </tr>`;
}

/** The basket page: one line per product with its amount, a remove button, and the total. */
export function renderBasketPage(lines: BasketLine[], totalHalere: number, basketCount: number): string {
  const body =
    lines.length === 0
      ? `<section class="basket"><h2>Your basket</h2>
<p class="empty">Your basket is empty. <a href="/">Back to the store</a>.</p>
</section>`
      : `<section class="basket"><h2>Your basket</h2>
<table class="basket">
  <thead>
    <tr><th>Product</th><th class="num">Price</th><th>Amount</th><th><span hidden>Remove</span></th><th class="num">Line total</th></tr>
  </thead>
  <tbody>
${lines.map(renderBasketLine).join('\n')}
  </tbody>
</table>
<p class="total">Total: <strong class="total-price">${escapeHtml(formatPrice(totalHalere))}</strong></p>
<p class="note">Shipping is added at checkout.</p>
<p><a href="/">Continue shopping</a></p>
</section>`;
  return layout('Your basket — Kettlebird', body, basketCount);
}
