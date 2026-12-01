import { esc, layout } from './html.ts';
import type { BasketFix, BasketLine, Totals } from './basket.ts';
import { t } from './texts.ts';

export type BasketNotice = keyof typeof t.basketNotice;

/** The totals, with the free-shipping limit that the page names. null: no free shipping. */
export type ShownTotals = Totals & { freeOver: number | null };

export function isBasketNotice(value: string | null): value is BasketNotice {
  return value !== null && Object.hasOwn(t.basketNotice, value);
}

/** The messages above the basket: one notice, and the lines that changed with the stock. */
export function basketNotes(fixes: BasketFix[], notice?: BasketNotice): string {
  return [...(notice ? [t.basketNotice[notice]] : []), ...fixes.map((f) => t.basketFix(t.sizedName(f.name, f.grams), f.now))]
    .map((text) => `<p class="notice">${esc(text)}</p>`)
    .join('\n');
}

/** Subtotal, shipping and total, as the last rows of a basket table. */
function totalRows(totals: Totals, extraCells: number): string {
  const extra = '<td></td>'.repeat(extraCells);
  const row = (name: string, label: string, koruny: number) =>
    `<tr class="${name}"><th colspan="4">${esc(label)}</th><td class="money">${esc(t.price(koruny))}</td>${extra}</tr>`;
  return [
    row('subtotal', t.subtotal, totals.subtotal),
    row('shipping', t.shipping, totals.shipping),
    row('total', t.total, totals.total),
  ].join('\n');
}

/**
 * The basket as a table, and the free-shipping rule under it (spec 002, A17). Each line
 * shows the size of a tea (spec 005, A4). With `editable`, each line has forms to change
 * the amount or remove it.
 */
export function basketTable(lines: BasketLine[], totals: ShownTotals, editable: boolean): string {
  const row = (l: BasketLine) => {
    const size = l.grams === null ? '' : `<input type="hidden" name="size" value="${l.grams}">`;
    const product = `<input type="hidden" name="product" value="${l.productId}">${size}`;
    const amount = editable
      ? `<form method="post" action="/basket/update">${product}<input type="number" name="quantity" value="${l.quantity}" min="0" max="${l.stock}" required aria-label="${esc(t.basketQuantity)}"> <button>${esc(t.basketChange)}</button></form>`
      : String(l.quantity);
    const remove = editable
      ? `\n<td><form method="post" action="/basket/remove">${product}<button>${esc(t.basketRemove)}</button></form></td>`
      : '';
    return `<tr class="line">
<td class="name">${esc(l.name)}</td>
<td class="size">${l.grams === null ? '' : esc(t.size(l.grams))}</td>
<td class="money">${esc(t.price(l.price))}</td>
<td>${amount}</td>
<td class="money">${esc(t.price(l.lineTotal))}</td>${remove}
</tr>`;
  };
  return `<table class="basket">
<thead><tr><th>${esc(t.basketProduct)}</th><th>${esc(t.basketSize)}</th><th class="money">${esc(t.basketPrice)}</th><th>${esc(t.basketQuantity)}</th><th class="money">${esc(t.basketLineTotal)}</th>${editable ? '<th></th>' : ''}</tr></thead>
<tbody>
${lines.map(row).join('\n')}
</tbody>
<tfoot>
${totalRows(totals, editable ? 1 : 0)}
</tfoot>
</table>${totals.freeOver === null ? '' : `\n<p class="shipping-rule">${esc(t.freeShippingRule(totals.freeOver))}</p>`}`;
}

/** The basket page: one row for each line, where the visitor changes the amount or removes it. */
export function basketPage(lines: BasketLine[], fixes: BasketFix[], totals: ShownTotals, notice?: BasketNotice): string {
  const content =
    lines.length === 0
      ? `<p class="empty">${esc(t.basketEmpty)}</p>`
      : `${basketTable(lines, totals, true)}
<p class="next"><a href="/checkout" class="button">${esc(t.toCheckout)}</a></p>`;
  const body = `<h2>${esc(t.basketTitle)}</h2>
${basketNotes(fixes, notice)}
${content}
<p><a href="/">${esc(t.backToStore)}</a></p>`;
  return layout(t.basketTitle, body);
}
