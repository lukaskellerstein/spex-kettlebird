import { MAX_QUANTITY, type BasketLine, type PricedBasket } from '../basket.ts';
import { canCheckout } from '../checkout.ts';
import { SHOP } from '../config.ts';
import { formatPrice } from '../money.ts';
import { html } from './html.ts';
import { layout } from './layout.ts';

const price = (cents: number) => formatPrice(cents, SHOP.currency, SHOP.locale);

/**
 * What is in the visitor's basket: each line, its amount and sum, the total,
 * and the way to the checkout. stockRefused: the checkout sent the visitor
 * back, because a line is out of stock now, or above the stock of now.
 */
export function basketPage(basket: PricedBasket, { stockRefused = false } = {}): string {
  const options = { basketCount: basket.count, onBasketPage: true };
  if (basket.lines.length === 0) {
    return layout(
      'Your basket',
      html`<section class="message">
        <h1>Your basket is empty</h1>
        <p><a href="/">See all our teas</a></p>
      </section>`,
      options,
    );
  }

  const ready = canCheckout(basket);
  return layout(
    'Your basket',
    html`<section class="basket">
        <h1>Your basket</h1>
        ${stockRefused && !ready
          ? html`<p class="notice" data-notice>We cannot take the order yet. Some things in your basket are out of stock now, or we have fewer than you asked for.</p>`
          : null}
        <ul class="basket-lines">
          ${basket.lines.map(basketLine)}
        </ul>
        <p class="basket-total">
          <span>Total, without shipping</span>
          <strong class="price" data-total>${price(basket.totalCents)}</strong>
        </p>
        ${ready
          ? html`<div class="basket-next">
          <p class="basket-shipping">Shipping inside ${SHOP.countryName}: ${price(SHOP.shippingCents)} for the whole order.</p>
          <a class="button" href="/checkout">Go to checkout</a>
        </div>`
          : html`<p class="basket-next basket-note" data-checkout-blocked>To check out, remove what is out of stock, and update the amounts marked in red.</p>`}
        <p><a href="/">Back to our teas</a></p>
      </section>`,
    options,
  );
}

function basketLine(line: BasketLine) {
  const outOfStock = line.quantity === 0;
  return html`
          <li class="basket-line${outOfStock ? ' is-out-of-stock' : ''}" data-line="${line.slug}">
            ${line.photoId === null
              ? html`<div class="basket-photo no-photo" aria-hidden="true"></div>`
              : html`<img class="basket-photo" src="/photos/${line.photoId}" alt="" width="96" height="72">`}
            <div class="basket-item">
              <h2 class="basket-name"><a href="/#product-${line.slug}">${line.name}</a></h2>
              <p class="basket-each">${price(line.priceCents)} each</p>
              ${outOfStock
                ? html`<p class="basket-note">Out of stock now. It is not in the total.</p>`
                : line.quantity < line.wanted
                  ? html`<p class="basket-note">We have only ${line.quantity}.</p>`
                  : null}
            </div>
            ${outOfStock ? null : amountForm(line)}
            <p class="basket-sum">${outOfStock ? null : price(line.totalCents)}</p>
            <form class="remove-form" method="post" action="/basket/remove">
              <input type="hidden" name="product" value="${line.productId}">
              <button class="link-button" type="submit">Remove<span class="visually-hidden"> ${line.name}</span></button>
            </form>
          </li>`;
}

function amountForm(line: BasketLine) {
  const id = `amount-${line.productId}`;
  return html`<form class="amount-form" method="post" action="/basket/update">
              <input type="hidden" name="product" value="${line.productId}">
              <label for="${id}">Amount<span class="visually-hidden"> of ${line.name}</span></label>
              <input id="${id}" name="quantity" type="number" min="0" max="${MAX_QUANTITY}" step="1"
                value="${line.quantity}" required>
              <button class="button button-small" type="submit">Update<span class="visually-hidden"> ${line.name}</span></button>
            </form>`;
}
