import type { BasketItem, BasketView } from '../basket.ts';
import { html, type SafeHtml } from '../html.ts';
import { formatPrice } from '../money.ts';
import { renderBasketLink, renderPage } from './layout.ts';

function renderLine(item: BasketItem, price: (minor: number) => string): SafeHtml {
  const id = item.productId;
  // The amount field has no `max`: the store answers an amount above the stock
  // with its own message, which names the stock.
  return html`<li>
<article class="basket-line" aria-labelledby="line-${id}">
<h2 id="line-${id}" class="line-name">${item.name}</h2>
<p class="line-each"><span class="price">${price(item.priceMinor)}</span> each</p>
<form class="line-update" method="post" action="/basket/update">
<input type="hidden" name="product" value="${id}">
<label for="amount-${id}">Amount</label>
<input id="amount-${id}" class="amount" type="number" name="amount" value="${item.amount}" min="0" step="1" inputmode="numeric" required>
<button type="submit" class="button button-quiet">Update</button>
</form>
<form class="line-remove" method="post" action="/basket/remove">
<input type="hidden" name="product" value="${id}">
<button type="submit" class="button button-quiet">Remove</button>
</form>
<p class="line-price">${price(item.linePriceMinor)}</p>
</article>
</li>`;
}

function renderMessages(messages: readonly string[]): SafeHtml | null {
  if (messages.length === 0) return null;
  return html`<div class="notices" role="status">
${messages.map((m) => html`<p>${m}</p>`)}
</div>`;
}

export function renderBasketPage(view: BasketView): string {
  const price = (minor: number) => formatPrice(minor, view.currency, view.locale);
  const content =
    view.items.length === 0
      ? html`<p class="empty">Your basket is empty.</p>
<p><a href="/">Back to the tea</a></p>`
      : html`<ul class="basket-lines" role="list">
${view.items.map((item) => renderLine(item, price))}
</ul>
<div class="basket-total">
<p class="total"><span class="total-label">Total</span> <strong class="total-price">${price(view.totalMinor)}</strong></p>
<p class="shipping-note">Shipping is not included.</p>
</div>
<p><a href="/">Back to the tea</a></p>`;
  return renderPage(
    'Your basket — Kettlebird',
    html`<header class="site-header"><div class="wrap header-row">
<p class="brand"><a href="/">Kettlebird</a></p>
${renderBasketLink(view.itemCount)}
</div></header>
<main class="wrap basket">
<h1>Your basket</h1>
${renderMessages(view.messages)}
${content}
</main>`,
  );
}
