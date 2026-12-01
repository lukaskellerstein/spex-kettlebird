import type { Catalog, CatalogGroup, CatalogProduct } from '../catalog.ts';
import { html, type SafeHtml } from '../html.ts';
import { formatPrice } from '../money.ts';
import { renderPage } from './layout.ts';

export const PLACEHOLDER_PHOTO = '/static/placeholder.svg';

function photoUrl(product: CatalogProduct): string {
  return product.photoId === null ? PLACEHOLDER_PHOTO : `/photos/${product.photoId}`;
}

function renderProduct(product: CatalogProduct, catalog: Catalog): SafeHtml {
  const stockClass = product.inStock ? 'stock stock-in' : 'stock stock-out';
  const stockText = product.inStock ? 'In stock' : 'Out of stock';
  return html`<li>
<article class="${product.inStock ? 'product' : 'product product-out'}" aria-labelledby="product-${product.id}">
<img class="product-photo" src="${photoUrl(product)}" alt="${product.name}" width="400" height="300" loading="lazy">
<div class="product-body">
<h3 id="product-${product.id}" class="product-name">${product.name}</h3>
<p class="product-text">${product.text}</p>
<p class="product-meta"><span class="price">${formatPrice(product.priceMinor, catalog.currency, catalog.locale)}</span> <span class="${stockClass}">${stockText}</span></p>
</div>
</article>
</li>`;
}

function renderGroup(group: CatalogGroup, catalog: Catalog): SafeHtml {
  return html`<section class="group" aria-labelledby="group-${group.kind}">
<h2 id="group-${group.kind}">${group.label}</h2>
<ul class="products" role="list">
${group.products.map((p) => renderProduct(p, catalog))}
</ul>
</section>`;
}

export function renderCatalogPage(catalog: Catalog): string {
  const content =
    catalog.groups.length === 0
      ? html`<p class="empty">No products yet.</p>`
      : catalog.groups.map((g) => renderGroup(g, catalog));
  return renderPage(
    'Kettlebird — loose-leaf tea, teapots and cups',
    html`<header class="site-header"><div class="wrap">
<h1>Kettlebird</h1>
<p class="tagline">Loose-leaf tea, teapots and cups from a small family business.</p>
</div></header>
<main class="wrap">
${content}
</main>`,
  );
}
