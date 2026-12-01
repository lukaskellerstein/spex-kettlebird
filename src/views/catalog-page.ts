import { html } from 'hono/html';
import { countPieces, lineLimit } from '../basket.ts';
import type { BasketEntry } from '../basket.ts';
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

// The add button, and how many pieces are already in the basket. An item
// out of stock gets neither. At the limit, the button is off.
function basketPart(p: Product, inBasket: number): Html | '' {
  if (p.stock === 0) return '';
  const atLimit = inBasket >= lineLimit(p);
  const note =
    inBasket > 0
      ? html`
          <p class="in-basket">V košíku: ${inBasket}${NBSP}ks${atLimit ? ' · víc nemáme' : ''}</p>`
      : '';
  return html`
          <form class="add-form" method="post" action="/kosik/pridat">
            <input type="hidden" name="slug" value="${p.slug}">
            <button type="submit"${atLimit ? html` disabled` : ''}>Do košíku</button>
          </form>${note}`;
}

function productCard(p: Product, inBasket: number): Html {
  const outOfStock = p.stock === 0;
  return html`
        <article class="product${outOfStock ? ' is-out-of-stock' : ''}" id="${p.slug}">
          <img src="/photos/${p.slug}.jpg" alt="${p.name}" width="600" height="600">
          <h3 class="product-name">${p.name}</h3>
          <p class="product-description">${p.description}</p>
          <p class="product-price">${priceLine(p)}</p>
          <p class="product-stock">${outOfStock ? 'Není skladem' : 'Skladem'}</p>${basketPart(p, inBasket)}
        </article>`;
}

function groupSection(group: CatalogGroup, inBasket: (slug: string) => number): Html {
  return html`
      <section id="${group.info.anchor}" class="group">
        <h2>${group.info.heading}</h2>
        <div class="products">${group.products.map((p) => productCard(p, inBasket(p.slug)))}
        </div>
      </section>`;
}

function menu(groups: readonly CatalogGroup[]): Html | '' {
  if (groups.length === 0) return '';
  return html`
      <nav aria-label="Skupiny">${groups.map((g) => html`<a href="#${g.info.anchor}">${g.info.menuLabel}</a>`)}</nav>`;
}

export function catalogPage(groups: readonly CatalogGroup[], basket: readonly BasketEntry[]): Html {
  const inBasket = (slug: string) => basket.find((entry) => entry.slug === slug)?.amount ?? 0;
  const header = html`
      <h1 class="brand">Kettlebird</h1>
      <p class="tagline">${TAGLINE}</p>${menu(groups)}`;
  const main =
    groups.length === 0
      ? html`<p class="empty">Zatím tu nic není.</p>`
      : html`${groups.map((g) => groupSection(g, inBasket))}`;
  return layout({ title: 'Kettlebird — sypané čaje, konvice a šálky', header, main, basketPieces: countPieces(basket) });
}
