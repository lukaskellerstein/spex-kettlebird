import type { ShopProductDetail, ShopUnit } from '../../catalog/index.ts';
import type { MoneyFormat } from '../../lib/money.ts';
import type { SafeHtml } from '../kernel/index.ts';
import { html } from '../kernel/index.ts';
import { photoUrl } from '../system/index.ts';
import { shopLayout } from './layout.ts';
import { shopText } from './text.ts';

// One unit: its size (when it has one), its price and its stock state. E02 adds
// the add-to-basket form to this item.
function unitItem(unit: ShopUnit, formatPrice: MoneyFormat): SafeHtml {
  const size = unit.sizeLabel === '' ? null : html`<span class="size">${unit.sizeLabel}</span> `;
  return html`<li>${size}<span class="price">${formatPrice(unit.priceMinor)}</span> <span class="stock">${unit.inStock ? shopText.inStock : shopText.outOfStock}</span></li>
`;
}

// A visible product's page: name, newest photo, short text and every unit.
// A missing photo or text leaves its element out; no unit reads out of stock.
export function productPage(product: ShopProductDetail, formatPrice: MoneyFormat): SafeHtml {
  const photo = product.photo === null ? null : html`<img src=${photoUrl(product.photo)} alt=${product.name}>
`;
  const text = product.shortText.trim() === '' ? null : html`<p>${product.shortText}</p>
`;
  const units =
    product.units.length === 0
      ? html`<p class="stock">${shopText.outOfStock}</p>`
      : html`<ul class="units">
${product.units.map((unit) => unitItem(unit, formatPrice))}</ul>`;
  return shopLayout({
    title: product.name,
    main: html`<article class="product">
<h1>${product.name}</h1>
${photo}${text}${units}
<p><a href="/">${shopText.backToShop}</a></p>
</article>`,
  });
}
