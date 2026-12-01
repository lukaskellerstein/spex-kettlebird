import { basketNotes, basketTable } from './basket-page.ts';
import type { BasketFix, BasketLine, Totals } from './basket.ts';
import { CHECKOUT_FIELDS, MAX_FIELD_LENGTH, type CheckoutErrors } from './checkout.ts';
import { esc, layout } from './html.ts';
import { t } from './texts.ts';

/** What the person typed, by input name. */
export type Typed = Record<string, string>;

function fields(typed: Typed, errors: CheckoutErrors): string {
  return CHECKOUT_FIELDS.map(({ field, input, type, autocomplete }) => {
    const error = errors[field];
    const described = error ? ` aria-invalid="true" aria-describedby="${input}-error"` : '';
    const message = error ? `\n<p class="error" id="${input}-error">${esc(error)}</p>` : '';
    return `<div class="field" id="field-${input}">
<label for="${input}">${esc(t.checkoutLabels[field])}</label>
<input type="${type}" id="${input}" name="${input}" value="${esc(typed[input] ?? '')}" autocomplete="${autocomplete}" maxlength="${MAX_FIELD_LENGTH}" required${described}>${message}
</div>`;
  }).join('\n');
}

/** The checkout page: the basket, read only, and the form for the address and email. */
export function checkoutPage(
  lines: BasketLine[],
  fixes: BasketFix[],
  totals: Totals,
  typed: Typed = {},
  errors: CheckoutErrors = {},
  notice?: string,
): string {
  const hasErrors = Object.keys(errors).length > 0;
  const body = `<h2>${esc(t.checkoutTitle)}</h2>
${notice ? `<p class="notice">${esc(notice)}</p>` : ''}
${basketNotes(fixes)}
${basketTable(lines, totals, false)}
<p><a href="/basket">${esc(t.basketTitle)}</a></p>
<form method="post" action="/checkout" class="checkout" novalidate>
${hasErrors ? `<p class="notice">${esc(t.checkoutFormHasErrors)}</p>` : ''}
<h3>${esc(t.checkoutAddress)}</h3>
<p>${esc(t.shipsOnlyInCzechia)}</p>
${fields(typed, errors)}
<p><button>${esc(t.checkoutSubmit)}</button></p>
</form>`;
  return layout(t.checkoutTitle, body);
}
