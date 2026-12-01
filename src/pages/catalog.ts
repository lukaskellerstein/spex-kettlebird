import { EMPTY_BASKET, type BasketSummary } from '../basket.ts';
import type { Catalog, CatalogGroup, CatalogProduct } from '../catalog.ts';
import { html, type SafeHtml } from '../html.ts';
import { formatPrice } from '../money.ts';
import { renderBasketLink, renderPage } from './layout.ts';

export const PLACEHOLDER_PHOTO = '/static/placeholder.svg';

function photoUrl(product: CatalogProduct): string {
  return product.photoId === null ? PLACEHOLDER_PHOTO : `/photos/${product.photoId}`;
}

/**
 * The basket part of a card: the amount in the basket, and the "Add to basket"
 * button. When the basket holds all the stock, a short text takes the place of
 * the button. It never shows the stock count.
 */
function renderBasketPart(product: CatalogProduct, basket: BasketSummary): SafeHtml | null {
  if (!product.inStock) return null;
  const inBasket = basket.products.get(product.id);
  const amount = inBasket ? html`<p class="in-basket">In your basket: ${inBasket.amount}</p>` : null;
  const action = inBasket?.allOfStock
    ? html`<p class="all-in">That is all we have.</p>`
    : html`<form class="add-form" method="post" action="/basket/add">
<input type="hidden" name="product" value="${product.id}">
<button type="submit" class="button">Add to basket</button>
</form>`;
  return html`<div class="product-basket">
${amount}${action}
</div>`;
}

function renderProduct(product: CatalogProduct, catalog: Catalog, basket: BasketSummary): SafeHtml {
  const stockClass = product.inStock ? 'stock stock-in' : 'stock stock-out';
  const stockText = product.inStock ? 'In stock' : 'Out of stock';
  return html`<li>
<article class="${product.inStock ? 'product' : 'product product-out'}" aria-labelledby="product-${product.id}">
<img class="product-photo" src="${photoUrl(product)}" alt="${product.name}" width="400" height="300" loading="lazy">
<div class="product-body">
<h3 id="product-${product.id}" class="product-name">${product.name}</h3>
<p class="product-text">${product.text}</p>
<p class="product-meta"><span class="price">${formatPrice(product.priceMinor, catalog.currency, catalog.locale)}</span> <span class="${stockClass}">${stockText}</span></p>
${renderBasketPart(product, basket)}
</div>
</article>
</li>`;
}

function renderGroup(group: CatalogGroup, catalog: Catalog, basket: BasketSummary): SafeHtml {
  return html`<section class="group" aria-labelledby="group-${group.kind}">
<h2 id="group-${group.kind}">${group.label}</h2>
<ul class="products" role="list">
${group.products.map((p) => renderProduct(p, catalog, basket))}
</ul>
</section>`;
}

export function renderCatalogPage(catalog: Catalog, basket: BasketSummary = EMPTY_BASKET): string {
  const content =
    catalog.groups.length === 0
      ? html`<p class="empty">No products yet.</p>`
      : catalog.groups.map((g) => renderGroup(g, catalog, basket));
  return renderPage(
    'Kettlebird — loose-leaf tea, teapots and cups',
    html`<header class="site-header"><div class="wrap header-row">
<div class="header-brand">
<h1>Kettlebird</h1>
<p class="tagline">Loose-leaf tea, teapots and cups from a small family business.</p>
</div>
${renderBasketLink(basket.itemCount)}
</div></header>
<main class="wrap">
${content}
</main>`,
  );
}
