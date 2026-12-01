import type { CatalogGroup, CatalogItem } from '../catalog.ts';
import { SHOP } from '../config.ts';
import { formatPrice } from '../money.ts';
import { html } from './html.ts';
import { layout } from './layout.ts';

/** The store front: every group, and every product in it. */
export function catalogPage(groups: CatalogGroup[]): string {
  if (groups.length === 0) {
    return layout(
      SHOP.name,
      html`<section class="message">
        <h1>Our teas</h1>
        <p>There is nothing in the store yet. Please come back soon.</p>
      </section>`,
    );
  }

  return layout(
    SHOP.name,
    html`<h1 class="visually-hidden">Our teas</h1>
      <nav class="groups-nav" aria-label="Groups">
        <ul>
          ${groups.map((group) => html`<li><a href="#${group.slug}">${group.name}</a></li>`)}
        </ul>
      </nav>
      ${groups.map(groupSection)}`,
  );
}

function groupSection(group: CatalogGroup) {
  return html`
      <section class="group" id="${group.slug}" aria-labelledby="${group.slug}-title">
        <h2 id="${group.slug}-title">${group.name}</h2>
        <ul class="products">
          ${group.items.map(productCard)}
        </ul>
      </section>`;
}

function productCard(item: CatalogItem) {
  const stock = item.inStock ? 'In stock' : 'Out of stock';
  return html`
          <li class="product${item.inStock ? '' : ' is-out-of-stock'}" data-product="${item.slug}">
            ${item.photoId === null
              ? html`<div class="product-photo no-photo" aria-hidden="true"></div>`
              : html`<img class="product-photo" src="/photos/${item.photoId}" alt="${item.name}"
                 width="400" height="300" loading="lazy">`}
            <div class="product-body">
              <h3 class="product-name">${item.name}</h3>
              <p class="product-text">${item.description}</p>
              <p class="product-meta">
                <span class="price">${formatPrice(item.priceCents, SHOP.currency, SHOP.locale)}</span>
                <span class="stock ${item.inStock ? 'in' : 'out'}">${stock}</span>
              </p>
            </div>
          </li>`;
}
