import { basketNotes, basketTable, type ShownTotals } from './basket-page.ts';
import type { BasketFix, BasketLine } from './basket.ts';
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

/** The tick that accepts the terms, with links to the terms and privacy pages (spec 002, A5). */
function termsTick(typed: Typed, errors: CheckoutErrors): string {
  const error = errors.terms;
  const checked = typed.terms === 'yes' ? ' checked' : '';
  const described = error ? ' aria-invalid="true" aria-describedby="terms-error"' : '';
  const message = error ? `\n<p class="error" id="terms-error">${esc(error)}</p>` : '';
  const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${esc(text)}</a>`;
  return `<div class="field tick" id="field-terms">
<input type="checkbox" id="terms" name="terms" value="yes" required${checked}${described}>
<label for="terms">${esc(t.acceptTerms)}</label>
<p class="links">${esc(t.readTerms)} ${link('/terms', t.termsLink)} ${esc(t.and)} ${link('/privacy', t.privacyLink)}.</p>${message}
</div>`;
}

/** The checkout page: the basket, read only, and the form for the address and email. */
export function checkoutPage(
  lines: BasketLine[],
  fixes: BasketFix[],
  totals: ShownTotals,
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
${termsTick(typed, errors)}
<p><button>${esc(t.checkoutSubmit)}</button></p>
</form>`;
  return layout(t.checkoutTitle, body);
}
