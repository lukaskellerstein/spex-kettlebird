import { MAX_QUANTITY, type BasketLine, type PricedBasket } from '../basket.ts';
import type { CatalogGroup, CatalogItem } from '../catalog.ts';
import { SHOP } from '../config.ts';
import { formatPrice } from '../money.ts';
import { html } from './html.ts';
import { layout } from './layout.ts';

/** The store front: every group, and every product in it. */
export function catalogPage(groups: CatalogGroup[], basket: PricedBasket): string {
  const options = { basketCount: basket.count };
  if (groups.length === 0) {
    return layout(
      SHOP.name,
      html`<section class="message">
        <h1>Our teas</h1>
        <p>There is nothing in the store yet. Please come back soon.</p>
      </section>`,
      options,
    );
  }

  const lines = new Map(basket.lines.map((line) => [line.productId, line]));
  return layout(
    SHOP.name,
    html`<h1 class="visually-hidden">Our teas</h1>
      <nav class="groups-nav" aria-label="Groups">
        <ul>
          ${groups.map((group) => html`<li><a href="#${group.slug}">${group.name}</a></li>`)}
        </ul>
      </nav>
      ${groups.map((group) => groupSection(group, lines))}`,
    options,
  );
}

function groupSection(group: CatalogGroup, lines: Map<number, BasketLine>) {
  return html`
      <section class="group" id="${group.slug}" aria-labelledby="${group.slug}-title">
        <h2 id="${group.slug}-title">${group.name}</h2>
        <ul class="products">
          ${group.items.map((item) => productCard(item, lines.get(item.id)))}
        </ul>
      </section>`;
}

function productCard(item: CatalogItem, line: BasketLine | undefined) {
  const stock = item.inStock ? 'In stock' : 'Out of stock';
  return html`
          <li class="product${item.inStock ? '' : ' is-out-of-stock'}" id="product-${item.slug}" data-product="${item.slug}">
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
              ${basketPart(item, line)}
            </div>
          </li>`;
}

/** What the card says about the basket, and the button that puts the product in. */
function basketPart(item: CatalogItem, line: BasketLine | undefined) {
  if (!line) return item.inStock ? addForm(item) : null;
  if (line.quantity === 0) {
    return html`<p class="in-basket">It is in <a href="/basket">your basket</a>, but it is out of stock now.</p>`;
  }
  const limit = line.quantity >= MAX_QUANTITY ? 'That is the most for one order.' : 'That is all we have.';
  return html`<p class="in-basket">In <a href="/basket">your basket</a>: ${line.quantity}</p>
              ${line.canAddMore ? addForm(item) : html`<p class="basket-limit">${limit}</p>`}`;
}

function addForm(item: CatalogItem) {
  return html`<form class="add-form" method="post" action="/basket/add">
                <input type="hidden" name="product" value="${item.id}">
                <button class="button" type="submit">Add<span class="visually-hidden"> ${item.name}</span> to basket</button>
              </form>`;
}
