import type { DatabaseSync } from 'node:sqlite';
import { esc, layout } from './html.ts';
import { hasSizes, KINDS, storeProducts, type Grams, type PricedSize, type StoreProduct } from './products.ts';
import { t } from './texts.ts';

/** A button that puts one piece of this product, in this size, in the basket. */
function addForm(productId: number, grams: Grams | null): string {
  const size = grams === null ? '' : `<input type="hidden" name="size" value="${grams}">`;
  return `<form method="post" action="/basket/add"><input type="hidden" name="product" value="${productId}">${size}<button>${esc(t.addToBasket)}</button></form>`;
}

/** One size of a tea: weight, price, and in stock with a button, or sold out (spec 005, A3 and A4). */
function sizeRow(productId: number, s: PricedSize): string {
  const stock =
    s.stock > 0
      ? `<span class="stock in">${esc(t.inStock)}</span>\n${addForm(productId, s.grams)}`
      : `<span class="stock out">${esc(t.soldOut)}</span>`;
  return `<li class="size" data-grams="${s.grams}"><span class="grams">${esc(t.size(s.grams))}</span> <span class="price">${esc(t.price(s.price))}</span> ${stock}</li>`;
}

function card(p: StoreProduct): string {
  const photo = p.hasPhoto
    ? `<img src="/photos/${p.id}?v=${p.photoVersion}" alt="${esc(p.name)}" width="320" height="240" loading="lazy">`
    : `<div class="no-photo">${esc(t.noPhoto)}</div>`;
  const offer = hasSizes(p.kind)
    ? `<ul class="sizes">\n${p.sizes.map((s) => sizeRow(p.id, s)).join('\n')}\n</ul>`
    : `<p class="price">${esc(t.price(p.price))}</p>\n${
        p.stock > 0
          ? `<p class="stock in">${esc(t.inStock)}</p>\n${addForm(p.id, null)}`
          : `<p class="stock out">${esc(t.soldOut)}</p>`
      }`;
  return `<article class="product">
${photo}
<h3>${esc(p.name)}</h3>
<p class="text">${esc(p.description)}</p>
${offer}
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
