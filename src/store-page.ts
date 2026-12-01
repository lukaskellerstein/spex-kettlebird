import type { DatabaseSync } from 'node:sqlite';
import { esc, layout } from './html.ts';
import { KINDS, storeProducts, type StoreProduct } from './products.ts';
import { t } from './texts.ts';

function card(p: StoreProduct): string {
  const photo = p.hasPhoto
    ? `<img src="/photos/${p.id}?v=${p.photoVersion}" alt="${esc(p.name)}" width="320" height="240" loading="lazy">`
    : `<div class="no-photo">${esc(t.noPhoto)}</div>`;
  const stock =
    p.stock > 0
      ? `<p class="stock in">${esc(t.inStock)}</p>
<form method="post" action="/basket/add"><input type="hidden" name="product" value="${p.id}"><button>${esc(t.addToBasket)}</button></form>`
      : `<p class="stock out">${esc(t.soldOut)}</p>`;
  return `<article class="product">
${photo}
<h3>${esc(p.name)}</h3>
<p class="text">${esc(p.description)}</p>
<p class="price">${esc(t.price(p.price))}</p>
${stock}
</article>`;
}

/** The store page: products for sale, grouped by kind. A kind with nothing to show is left out. */
export function storePage(db: DatabaseSync): string {
  const products = storeProducts(db);
  const groups = KINDS.map((kind) => ({ kind, items: products.filter((p) => p.kind === kind) }))
    .filter((g) => g.items.length > 0)
    .map(
      (g) => `<section class="kind" id="${g.kind}">
<h2>${esc(t.kinds[g.kind])}</h2>
<div class="products">
${g.items.map(card).join('\n')}
</div>
</section>`,
    );
  const body = groups.length > 0 ? groups.join('\n') : `<p class="empty">${esc(t.storeEmpty)}</p>`;
  return layout(t.storeName, body);
}
