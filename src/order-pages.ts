import { esc, layout } from './html.ts';
import { t } from './texts.ts';

/** The thank-you page after a paid payment. */
export function thanksPage(number: string): string {
  const body = `<h2>${esc(t.thanksTitle)}</h2>
<p class="order-number"><strong>${esc(t.orderNumber(number))}</strong></p>
<p>${esc(t.thanksText)}</p>
<p><a href="/">${esc(t.backToStore)}</a></p>`;
  return layout(t.thanksTitle, body);
}

/** The person came back, but the provider has no result yet. */
export function paymentPendingPage(): string {
  const body = `<h2>${esc(t.paymentPendingTitle)}</h2>
<p>${esc(t.paymentPending)}</p>`;
  return layout(t.paymentPendingTitle, body);
}
