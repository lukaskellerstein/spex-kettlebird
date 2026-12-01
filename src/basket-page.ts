import { esc, layout } from './html.ts';
import type { BasketFix, BasketLine } from './basket.ts';
import { t } from './texts.ts';

export type BasketNotice = keyof typeof t.basketNotice;

export function isBasketNotice(value: string | null): value is BasketNotice {
  return value !== null && Object.hasOwn(t.basketNotice, value);
}

function line(l: BasketLine): string {
  const product = `<input type="hidden" name="product" value="${l.productId}">`;
  return `<tr class="line">
<td class="name">${esc(l.name)}</td>
<td class="money">${esc(t.price(l.price))}</td>
<td><form method="post" action="/basket/update">${product}<input type="number" name="quantity" value="${l.quantity}" min="0" max="${l.stock}" required aria-label="${esc(t.basketQuantity)}"> <button>${esc(t.basketChange)}</button></form></td>
<td class="money">${esc(t.price(l.lineTotal))}</td>
<td><form method="post" action="/basket/remove">${product}<button>${esc(t.basketRemove)}</button></form></td>
</tr>`;
}

/** The basket page: one row for each line, where the visitor changes the amount or removes it. */
export function basketPage(lines: BasketLine[], fixes: BasketFix[], notice?: BasketNotice): string {
  const notes = [
    ...(notice ? [t.basketNotice[notice]] : []),
    ...fixes.map((f) => t.basketFix(f.name, f.now)),
  ].map((text) => `<p class="notice">${esc(text)}</p>`);
  const table =
    lines.length === 0
      ? `<p class="empty">${esc(t.basketEmpty)}</p>`
      : `<table class="basket">
<thead><tr><th>${esc(t.basketProduct)}</th><th class="money">${esc(t.basketPrice)}</th><th>${esc(t.basketQuantity)}</th><th class="money">${esc(t.basketLineTotal)}</th><th></th></tr></thead>
<tbody>
${lines.map(line).join('\n')}
</tbody>
</table>`;
  const body = `<h2>${esc(t.basketTitle)}</h2>
${notes.join('\n')}
${table}
<p><a href="/">${esc(t.backToStore)}</a></p>`;
  return layout(t.basketTitle, body);
}
