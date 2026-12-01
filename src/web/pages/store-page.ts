// The store page (contracts/store-page.md). The class names and the
// aria-labelledby links are part of the contract: the tests find products with them.
// The stock count is never in the HTML (FR-011).
import { html } from 'hono/html';
import { groupByCode } from '../../catalog/groups.ts';
import type { StorePage } from '../../catalog/page-model.ts';
import { formatPrice } from '../../catalog/price.ts';
import { type Product, stockMark } from '../../catalog/product.ts';
import { type Html, renderLayout } from './layout.ts';

const PLACEHOLDER_URL = '/static/placeholder.svg';

export function renderStorePage(model: StorePage): Html {
  const main =
    model.groups.length === 0
      ? html`<p class="empty">No products yet</p>`
      : model.groups.map(
          (group) => html`<section class="group" aria-labelledby="group-${group.code}">
<h2 id="group-${group.code}">${group.heading}</h2>
<ul class="products">
${group.products.map(renderProduct)}
</ul>
</section>
`,
        );
  return renderLayout({ title: 'Kettlebird — tea, teapots and cups', main: html`${main}` });
}

function renderProduct(product: Product): Html {
  const src = product.hasPhoto ? `/photos/${product.id}` : PLACEHOLDER_URL;
  const unit = groupByCode(product.groupCode).unit;
  const stock = stockMark(product.stock);
  return html`<li class="product">
<img src="${src}" alt="${product.name}" width="800" height="600">
<h3>${product.name}</h3>
<p class="text">${product.shortText}</p>
<p class="price">${formatPrice(product.priceCzk)} <span class="unit">${unit}</span></p>
<p class="stock ${stock.className}">${stock.text}</p>
</li>
`;
}
