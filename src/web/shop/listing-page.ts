import type { ShopCategory, ShopProduct } from '../../catalog/index.ts';
import type { SafeHtml } from '../kernel/index.ts';
import { html } from '../kernel/index.ts';
import { shopLayout } from './layout.ts';
import { shopText } from './text.ts';

// The product page's path; slugs are unique (Consistency conventions, Ids).
export function productPath(slug: string): string {
  return `/product/${encodeURIComponent(slug)}`;
}

function productItem(product: ShopProduct): SafeHtml {
  return html`<li><a href=${productPath(product.slug)}>${product.name}</a> <span>${product.inStock ? shopText.inStock : shopText.outOfStock}</span></li>`;
}

function kindSection(category: ShopCategory): SafeHtml {
  const products =
    category.products.length === 0
      ? html`<p>${shopText.emptyKind}</p>`
      : html`<ul>
${category.products.map((product) => html`${productItem(product)}
`)}</ul>`;
  return html`<section id=${`kind-${category.slug}`}>
<h2>${shopText.kindNames[category.slug]}</h2>
${products}
</section>
`;
}

// The shop's front page: every kind in order, each with its visible products.
export function listingPage(catalog: readonly ShopCategory[]): SafeHtml {
  return shopLayout({
    title: shopText.listingTitle,
    main: html`<h1>${shopText.listingTitle}</h1>
${catalog.map(kindSection)}`,
  });
}
