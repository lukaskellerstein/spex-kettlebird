import type { PricedBasket } from '../basket.ts';
import { MAX_QTY } from '../basket.ts';
import { type Category, LOW_STOCK, type ProductFull, type Variant } from '../catalog.ts';
import { type Formatter, itemName, orderNumber, sizeLabel } from '../format.ts';
import { type Html, html, paragraphs } from '../html.ts';
import type { Customer, Order, OrderItem } from '../orders.ts';
import { notice } from './layout.ts';

function photoTag(photoId: number | null, alt: string, cls = ''): Html {
  return photoId
    ? html`<img class="${cls}" src="/photo/${photoId}" alt="${alt}" loading="lazy">`
    : html`<img class="${cls} placeholder" src="/static/placeholder.svg" alt="">`;
}

function stockText(stock: number): Html {
  if (stock <= 0) return html`<span class="stock out">Sold out</span>`;
  if (stock <= LOW_STOCK) return html`<span class="stock low">Only ${stock} left</span>`;
  return html`<span class="stock in">In stock</span>`;
}

function shortText(text: string, max = 120): string {
  const first = text.split(/\r?\n\s*\r?\n/)[0]?.trim() ?? '';
  return first.length > max ? `${first.slice(0, max).replace(/\s+\S*$/, '')}…` : first;
}

function priceFrom(variants: Variant[], fmt: Formatter): string {
  const prices = variants.map((v) => v.price);
  const min = Math.min(...prices);
  return variants.length > 1 && prices.some((p) => p !== min) ? `from ${fmt.money(min)}` : fmt.money(min);
}

export function homePage(groups: { category: Category; products: ProductFull[] }[], fmt: Formatter): Html {
  if (!groups.length) return html`<p class="empty">Our shelves are being filled. Please come back soon.</p>`;
  return html`${groups.map(
    (g) => html`<section class="category" id="${g.category.slug}">
  <h2>${g.category.name}</h2>
  <div class="grid">
    ${g.products.map((p) => {
      const inStock = p.variants.reduce((n, v) => n + Math.max(0, v.stock), 0);
      return html`<a class="card" href="/p/${p.slug}">
      ${photoTag(p.photo_id, p.name)}
      <h3>${p.name}</h3>
      <p class="short">${shortText(p.description)}</p>
      <p class="meta"><span class="price">${priceFrom(p.variants, fmt)}</span> ${stockText(inStock)}</p>
    </a>`;
    })}
  </div>
</section>`,
  )}`;
}

export function productPage(p: ProductFull, fmt: Formatter): Html {
  const sized = p.variants.some((v) => v.size_grams > 0);
  const available = p.variants.filter((v) => v.stock > 0);
  const first = available[0];
  const maxQty = Math.min(MAX_QTY, Math.max(...p.variants.map((v) => v.stock), 1));
  return html`<p class="crumbs"><a href="/#${p.category.slug}">${p.category.name}</a></p>
<article class="product">
  <div class="photo">${photoTag(p.photo_id, p.name, 'big')}</div>
  <div class="info">
    <h1>${p.name}</h1>
    <div class="description">${paragraphs(p.description)}</div>
    ${available.length
      ? html`<form method="post" action="/basket/add" class="buy">
      ${sized
        ? html`<fieldset class="sizes"><legend>Size</legend>
        ${p.variants.map(
          (v) => html`<label class="${v.stock <= 0 ? 'disabled' : ''}">
          <input type="radio" name="variant" value="${v.id}" ${v.id === first!.id ? 'checked' : ''} ${v.stock <= 0 ? 'disabled' : ''} required>
          <span class="size">${sizeLabel(v.size_grams)}</span>
          <span class="price">${fmt.money(v.price)}</span>
          ${stockText(v.stock)}
        </label>`,
        )}
      </fieldset>`
        : html`<input type="hidden" name="variant" value="${first!.id}">
      <p class="price big">${fmt.money(first!.price)}</p>
      <p>${stockText(first!.stock)}</p>`}
      <label class="qty">Quantity <input type="number" name="qty" value="1" min="1" max="${maxQty}" required></label>
      <button class="primary">Add to basket</button>
    </form>`
      : html`<p class="price big">${priceFrom(p.variants, fmt)}</p><p>${stockText(0)}</p>`}
  </div>
</article>`;
}

export function basketPage(b: PricedBasket, fmt: Formatter, freeFrom: number, messages: string[]): Html {
  if (!b.lines.length) {
    return html`<h1>Your basket</h1>${notice(messages)}<p class="empty">Your basket is empty. <a href="/">See our teas</a>.</p>`;
  }
  return html`<h1>Your basket</h1>
${notice(messages)}
<form method="post" action="/basket/update">
<table class="basket">
  <thead><tr><th colspan="2">Item</th><th class="num">Price</th><th class="num">Quantity</th><th class="num">Total</th><th></th></tr></thead>
  <tbody>
  ${b.lines.map(
    (l) => html`<tr>
    <td class="thumb">${photoTag(l.photoId, l.productName, 'thumb')}</td>
    <td><a href="/p/${l.productSlug}">${itemName(l.productName, l.sizeGrams)}</a></td>
    <td class="num">${fmt.money(l.unitPrice)}</td>
    <td class="num"><input type="number" name="qty_${l.variantId}" value="${l.quantity}" min="0" max="${Math.min(MAX_QTY, l.stock)}" aria-label="Quantity"></td>
    <td class="num">${fmt.money(l.lineTotal)}</td>
    <td><button class="link" name="remove" value="${l.variantId}">Remove</button></td>
  </tr>`,
  )}
  </tbody>
  ${totalsRows(b, fmt, freeFrom, 6)}
</table>
<div class="actions">
  <button>Update basket</button>
  <button class="primary" name="go" value="checkout">Go to checkout</button>
</div>
</form>`;
}

function totalsRows(t: { subtotal: number; shipping: number; total: number }, fmt: Formatter, freeFrom: number, cols: number): Html {
  const span = cols - 2;
  const hint =
    freeFrom > 0 && t.shipping > 0 ? html`<br><small class="muted">Free shipping from ${fmt.money(freeFrom)}</small>` : '';
  return html`<tfoot>
    <tr><td colspan="${span}">Items</td><td class="num">${fmt.money(t.subtotal)}</td>${cols > 5 ? html`<td></td>` : ''}</tr>
    <tr><td colspan="${span}">Shipping${hint}</td><td class="num">${t.shipping ? fmt.money(t.shipping) : 'Free'}</td>${cols > 5 ? html`<td></td>` : ''}</tr>
    <tr class="total"><td colspan="${span}">Total <small class="muted">VAT included</small></td><td class="num">${fmt.money(t.total)}</td>${cols > 5 ? html`<td></td>` : ''}</tr>
  </tfoot>`;
}

function summaryTable(lines: { name: string; quantity: number; total: number }[], t: { subtotal: number; shipping: number; total: number }, fmt: Formatter, freeFrom: number): Html {
  return html`<table class="summary">
  <tbody>${lines.map((l) => html`<tr><td>${l.quantity} ×</td><td>${l.name}</td><td class="num">${fmt.money(l.total)}</td></tr>`)}</tbody>
  ${totalsRows(t, fmt, freeFrom, 4)}
</table>`;
}

const EMPTY_CUSTOMER: Customer = { name: '', email: '', phone: '', address1: '', address2: '', city: '', postcode: '', note: '' };

export function checkoutPage(
  b: PricedBasket,
  fmt: Formatter,
  freeFrom: number,
  customer: Customer = EMPTY_CUSTOMER,
  errors: Record<string, string> = {},
  messages: string[] = [],
): Html {
  const input = (name: keyof Customer, label: string, attrs: { type?: string; required?: boolean; autocomplete?: string; max?: number } = {}) => html`
    <label class="field ${errors[name] ? 'has-error' : ''}">
      <span>${label}${attrs.required ? '' : html` <small class="muted">(optional)</small>`}</span>
      <input type="${attrs.type ?? 'text'}" name="${name}" value="${customer[name]}" maxlength="${attrs.max ?? 200}" ${attrs.required ? 'required' : ''} autocomplete="${attrs.autocomplete ?? 'on'}">
      ${errors[name] ? html`<small class="error">${errors[name]}</small>` : ''}
    </label>`;
  return html`<h1>Checkout</h1>
${notice(messages, 'error')}
<div class="checkout">
  <form method="post" action="/checkout" class="form">
    <h2>Where do we send your tea?</h2>
    ${input('name', 'Full name', { required: true, autocomplete: 'name', max: 100 })}
    ${input('email', 'Email', { type: 'email', required: true, autocomplete: 'email', max: 200 })}
    ${input('phone', 'Phone, for the courier', { type: 'tel', autocomplete: 'tel', max: 40 })}
    ${input('address1', 'Street and house number', { required: true, autocomplete: 'address-line1' })}
    ${input('address2', 'Apartment, floor, company', { autocomplete: 'address-line2' })}
    <div class="row">
      ${input('postcode', 'Postcode', { required: true, autocomplete: 'postal-code', max: 20 })}
      ${input('city', 'Town or city', { required: true, autocomplete: 'address-level2', max: 100 })}
    </div>
    <p class="field"><span>Country</span> <strong>${fmt.countryName}</strong> <small class="muted">We ship only within ${fmt.countryName}.</small></p>
    <label class="field"><span>Note for us <small class="muted">(optional)</small></span>
      <textarea name="note" rows="3" maxlength="1000">${customer.note}</textarea></label>
    <button class="primary big">Pay ${fmt.money(b.total)}</button>
    <p class="muted small">You pay on the next page, on a secure payment page. We do not see your card number.</p>
  </form>
  <aside>
    <h2>Your order</h2>
    ${summaryTable(
      b.lines.map((l) => ({ name: itemName(l.productName, l.sizeGrams), quantity: l.quantity, total: l.lineTotal })),
      b,
      fmt,
      freeFrom,
    )}
    <p><a href="/basket">Change the basket</a></p>
  </aside>
</div>`;
}

export function orderPage(order: Order, items: OrderItem[], fmt: Formatter): Html {
  const head = {
    pending: html`<h1>We are waiting for your payment</h1>
      <p>The payment provider has not confirmed the payment yet. This takes a few seconds, sometimes a minute.
      <a href="">Reload this page</a>.</p>`,
    paid: html`<h1>Thank you for your order!</h1>
      <p>We received your payment. We sent a confirmation to <strong>${order.email}</strong>.
      We will email you again when the parcel is on its way.</p>`,
    shipped: html`<h1>Your order is on its way</h1>
      <p>We shipped it on ${order.shipped_at ? fmt.date(order.shipped_at) : ''}.${order.tracking ? html` Tracking: <strong>${order.tracking}</strong>` : ''}</p>`,
    cancelled: order.refunded_at
      ? html`<h1>This order was cancelled</h1>
      <p>We did not ship it, and we gave back the full amount, ${fmt.money(order.total)}.
      The money goes back the way you paid. Your bank can take 5 to 10 working days to show it.</p>`
      : html`<h1>This order was cancelled</h1>
      <p>The payment was not finished, so we did not take any money. Your basket is still here: <a href="/basket">go to the basket</a>.</p>`,
  }[order.status];
  return html`<div class="order-page">
${head}
<h2>Order ${orderNumber(order.id)}</h2>
${summaryTable(
  items.map((i) => ({ name: itemName(i.product_name, i.size_grams), quantity: i.quantity, total: i.unit_price * i.quantity })),
  order,
  fmt,
  0,
)}
<h2>Shipping address</h2>
<address>${order.name}<br>${order.address1}<br>${order.address2 ? html`${order.address2}<br>` : ''}${order.postcode} ${order.city}<br>${fmt.countryName}</address>
<p><a href="/">Back to the store</a></p>
</div>`;
}

export function fakePayPage(order: Order, fmt: Formatter): Html {
  return html`<div class="fake-pay">
<p class="notice error"><strong>Test payment page.</strong> The store runs without Stripe. No real money moves. Set STRIPE_SECRET_KEY to take real payments.</p>
<h1>Pay ${fmt.money(order.total)}</h1>
<p>Order ${orderNumber(order.id)} for ${order.name}</p>
<form method="post" class="actions">
  <button class="primary" name="action" value="pay">Pay (test)</button>
  <button name="action" value="cancel">Cancel and go back</button>
</form>
</div>`;
}

export function infoPage(text: string, shopName: string): Html {
  return html`<article class="info-page"><h1>About ${shopName}</h1>${paragraphs(text)}</article>`;
}

export function messagePage(title: string, message: string): Html {
  return html`<div class="message-page"><h1>${title}</h1><p>${message}</p><p><a href="/">Back to the store</a></p></div>`;
}
