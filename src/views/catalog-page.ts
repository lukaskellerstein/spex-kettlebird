import { html } from 'hono/html';
import type { CatalogGroup, Product } from '../catalog.ts';
import { formatPrice } from '../money.ts';
import { layout, TAGLINE } from './layout.ts';
import type { Html } from './layout.ts';

const NBSP = ' ';

// "100 g · 220 Kč" for a tea, "1 290 Kč" for a teapot or a cup.
export function priceLine(p: Pick<Product, 'priceHalere' | 'packGrams'>): string {
  const price = formatPrice(p.priceHalere);
  return p.packGrams === null ? price : `${p.packGrams}${NBSP}g · ${price}`;
}

function productCard(p: Product): Html {
  const outOfStock = p.stock === 0;
  return html`
        <article class="product${outOfStock ? ' is-out-of-stock' : ''}" id="${p.slug}">
          <img src="/photos/${p.slug}.jpg" alt="${p.name}" width="600" height="600">
          <h3 class="product-name">${p.name}</h3>
          <p class="product-description">${p.description}</p>
          <p class="product-price">${priceLine(p)}</p>
          <p class="product-stock">${outOfStock ? 'Není skladem' : 'Skladem'}</p>
        </article>`;
}

function groupSection(group: CatalogGroup): Html {
  return html`
      <section id="${group.info.anchor}" class="group">
        <h2>${group.info.heading}</h2>
        <div class="products">${group.products.map((p) => productCard(p))}
        </div>
      </section>`;
}

function menu(groups: readonly CatalogGroup[]): Html | '' {
  if (groups.length === 0) return '';
  return html`
      <nav aria-label="Skupiny">${groups.map((g) => html`<a href="#${g.info.anchor}">${g.info.menuLabel}</a>`)}</nav>`;
}

export function catalogPage(groups: readonly CatalogGroup[]): Html {
  const header = html`
      <h1 class="brand">Kettlebird</h1>
      <p class="tagline">${TAGLINE}</p>${menu(groups)}`;
  const main =
    groups.length === 0
      ? html`<p class="empty">Zatím tu nic není.</p>`
      : html`${groups.map((g) => groupSection(g))}`;
  return layout({ title: 'Kettlebird — sypané čaje, konvice a šálky', header, main });
}
