import type { PricedBasket } from '../basket.ts';
import {
  MAX_LENGTH,
  totalsOf,
  type Details,
  type Field,
  type FieldErrors,
  type Order,
  type Totals,
} from '../checkout.ts';
import { SHOP } from '../config.ts';
import { formatPrice } from '../money.ts';
import { html, type SafeHtml } from './html.ts';
import { layout } from './layout.ts';

const price = (cents: number) => formatPrice(cents, SHOP.currency, SHOP.locale);

export type CheckoutPageOptions = {
  basket: PricedBasket;
  details: Details;
  errors: FieldErrors;
  /** A random key for this form. A second click sends it again, and gets the same order. */
  formKey: string;
  /** True when the total changed after the visitor saw it. */
  totalChanged?: boolean;
};

/** The checkout: what the visitor orders, what it costs, and the form for the address. */
export function checkoutPage({ basket, details, errors, formKey, totalChanged = false }: CheckoutPageOptions): string {
  const totals = totalsOf(basket);
  const hasErrors = Object.keys(errors).length > 0;
  return layout(
    'Checkout',
    html`<section class="checkout">
        <h1>Checkout</h1>
        ${totalChanged
          ? html`<p class="notice" data-notice>The total changed while you were on this page. Please check it, then place the order again.</p>`
          : null}
        ${hasErrors ? html`<p class="notice" data-notice>Please check the fields marked below.</p>` : null}
        <div class="checkout-grid">
          <section class="summary" aria-labelledby="summary-title">
            <h2 id="summary-title">Your order</h2>
            ${summary(basket.lines, totals)}
            <p><a href="/basket">Change your basket</a></p>
          </section>
          <form class="checkout-form" method="post" action="/checkout" novalidate>
            <input type="hidden" name="key" value="${formKey}">
            <input type="hidden" name="total" value="${totals.totalCents}">
            <fieldset>
              <legend>Your name and email</legend>
              ${field('name', 'Name', details, errors, { autocomplete: 'name' })}
              ${field('email', 'Email', details, errors, { type: 'email', autocomplete: 'email' })}
            </fieldset>
            <fieldset>
              <legend>Where we send it</legend>
              ${field('street', 'Street and house number', details, errors, { autocomplete: 'address-line1' })}
              ${field('city', 'Town or city', details, errors, { autocomplete: 'address-level2' })}
              ${field('postalCode', 'Postal code', details, errors, {
                autocomplete: 'postal-code',
                inputmode: 'numeric',
                hint: 'For example 110 00.',
              })}
              <p class="field-country">Country: <strong>${SHOP.countryName}</strong>. We ship only inside ${SHOP.countryName}.</p>
            </fieldset>
            <p class="checkout-total">
              <span>Total, with shipping</span>
              <strong class="price" data-checkout-total>${price(totals.totalCents)}</strong>
            </p>
            <button class="button" type="submit">Place order</button>
          </form>
        </div>
      </section>`,
    { basketCount: basket.count },
  );
}

type FieldOptions = { type?: string; autocomplete: string; inputmode?: string; hint?: string };

function field(name: Field, label: string, details: Details, errors: FieldErrors, options: FieldOptions) {
  const id = `field-${name}`;
  const error = errors[name];
  const described = [options.hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  return html`<div class="field${error ? ' has-error' : ''}">
                <label for="${id}">${label}</label>
                ${options.hint ? html`<p class="field-hint" id="${id}-hint">${options.hint}</p>` : null}
                <input id="${id}" name="${name}" type="${options.type ?? 'text'}" value="${details[name]}"
                  autocomplete="${options.autocomplete}" maxlength="${MAX_LENGTH[name]}" required${
                    options.inputmode ? html` inputmode="${options.inputmode}"` : null
                  }${described ? html` aria-describedby="${described}"` : null}${error ? html` aria-invalid="true"` : null}>
                ${error ? html`<p class="field-error" id="${id}-error">${error}</p>` : null}
              </div>`;
}

/** The page after the order: its number, what is in it, and where it goes. */
export function orderPage(order: Order, basketCount: number): string {
  return layout(
    `Order ${order.id}`,
    html`<section class="order">
        <h1>Thank you for your order</h1>
        <p class="order-number">Your order number is <strong data-order-number>${order.id}</strong>.</p>
        <p>We have your order. Keep the link to this page to see the order again.</p>
        <div class="checkout-grid">
          <section class="summary" aria-labelledby="summary-title">
            <h2 id="summary-title">What you ordered</h2>
            ${summary(order.lines, order)}
          </section>
          <section class="order-address" aria-labelledby="address-title">
            <h2 id="address-title">Where we send it</h2>
            <address>
              ${order.name}<br>
              ${order.street}<br>
              ${order.postalCode} ${order.city}<br>
              ${order.country === SHOP.country ? SHOP.countryName : order.country}
            </address>
            <p>Email: ${order.email}</p>
          </section>
        </div>
        <p><a href="/">Back to our teas</a></p>
      </section>`,
    { basketCount },
  );
}

/** The lines of an order, and the amounts under them. */
function summary(lines: { name: string; quantity: number; totalCents: number }[], totals: Totals): SafeHtml {
  return html`<ul class="summary-lines">
              ${lines.map(
                (line) => html`<li class="summary-line">
                <span><span class="summary-quantity">${line.quantity} ×</span> ${line.name}</span>
                <span>${price(line.totalCents)}</span>
              </li>`,
              )}
            </ul>
            <dl class="summary-totals">
              <div><dt>Products</dt><dd data-items>${price(totals.itemsCents)}</dd></div>
              <div><dt>Shipping</dt><dd data-shipping>${price(totals.shippingCents)}</dd></div>
              <div class="summary-total"><dt>Total</dt><dd data-total>${price(totals.totalCents)}</dd></div>
            </dl>`;
}
