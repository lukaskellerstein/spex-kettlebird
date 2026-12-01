// The basket page and the basket area (002 contracts/basket-ui.md). The class
// names are part of the contract: the script and the tests find parts with them.
// No `max` attribute and no data attribute but the product id: the stock
// count never goes in the HTML (001 FR-011).
import { html } from 'hono/html';
import type { BasketView, ViewLine } from '../../basket/basket.ts';
import { groupByCode } from '../../catalog/groups.ts';
import { formatPrice } from '../../catalog/price.ts';
import {
  basketEmpty,
  droppedNamed,
  droppedUnnamed,
  noMoreInStock,
  noScript,
  outOfStock,
  shippingNote,
} from '../../messages.ts';
import { type Html, renderLayout } from './layout.ts';

const PLACEHOLDER_URL = '/static/placeholder.svg';

/** The page frame. The script fills #basket-area through POST /basket/view. */
export function renderBasketPage(): Html {
  return renderLayout({
    title: 'Kettlebird — your basket',
    main: html`<h2>Your basket</h2>
<noscript><p>${noScript()}</p></noscript>
<div id="basket-area" aria-live="polite"></div>
<p><a class="back-to-store" href="/">Back to the store</a></p>`,
  });
}

/** The `html` of POST /basket/view. */
export function renderBasketArea(view: BasketView): Html {
  const dropped = view.dropped.map(
    (name) => html`<p class="dropped">${name === '' ? droppedUnnamed() : droppedNamed(name)}</p>
`,
  );
  if (view.lines.length === 0) {
    return html`${dropped}<p class="empty">${basketEmpty()}</p>`;
  }
  return html`<div class="basket">
${dropped}<ul class="basket-lines">
${view.lines.map(renderLine)}</ul>
<p class="total">Total <span class="total-price">${formatPrice(view.totalCzk)}</span></p>
<p class="shipping-note">${shippingNote()}</p>
</div>`;
}

function renderLine(line: ViewLine): Html {
  const { product } = line;
  const src = product.hasPhoto ? `/photos/${product.id}` : PLACEHOLDER_URL;
  const unit = groupByCode(product.groupCode).unit;
  const head = html`<img src="${src}" alt="${product.name}" width="800" height="600">
<h3>${product.name}</h3>
<p class="price">${formatPrice(product.priceCzk)} <span class="unit">${unit}</span></p>
`;
  const remove = html`<button type="button" class="remove" aria-label="Remove ${product.name}">Remove</button>
`;
  if (line.status === 'out-of-stock') {
    return html`<li class="basket-line out-of-stock" data-product-id="${product.id}">
${head}<p class="stock stock-out">${outOfStock()}</p>
${remove}</li>
`;
  }
  const down =
    line.amount <= 1
      ? html`<button type="button" class="amount-down" aria-label="One less ${product.name}" disabled>−</button>`
      : html`<button type="button" class="amount-down" aria-label="One less ${product.name}">−</button>`;
  return html`<li class="basket-line" data-product-id="${product.id}">
${head}<div class="amount">
${down}
<input type="number" class="amount-input" inputmode="numeric" min="1" step="1" value="${line.amount}" aria-label="Amount of ${product.name}">
<button type="button" class="amount-up" aria-label="One more ${product.name}">+</button>
</div>
<p class="line-price">${formatPrice(line.linePriceCzk ?? 0)}</p>
<p class="line-note" role="status">${line.lowered ? noMoreInStock() : ''}</p>
${remove}</li>
`;
}
