// All HTML pages. Plain functions returning html`` — escaping is automatic.
import { config } from './config.js';
import { html, raw, money, priceInput, dateTime } from './util.js';
import { stockLabel, SIZES } from './shop.js';

const STATUS = {
  awaiting_payment: 'Waiting for payment', paid: 'Paid, to ship', shipped: 'Shipped', cancelled: 'Cancelled',
};
export const statusText = (s) => STATUS[s] || s;

function imageTag(p, cls = '') {
  if (p.image) return html`<img class="${cls}" src="/uploads/${p.image}" alt="${p.name}" loading="lazy">`;
  return html`<div class="noimg ${cls}" role="img" aria-label="No photo yet">${[...p.name][0]?.toUpperCase() || '?'}</div>`;
}

export function layout({ title, body, basketCount = 0, categories = [], flash, admin }) {
  const pageTitle = title ? `${title} · ${config.shopName}` : config.shopName;
  return html`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${admin ? html`<meta name="robots" content="noindex">` : ''}<title>${pageTitle}</title><link rel="stylesheet" href="/static/style.css"></head>
<body>
${config.paymentProvider === 'mock' && !admin ? html`<div class="testbar">Test mode: payments are pretend, no money is taken.</div>` : ''}
<header class="site"><div class="wrap bar">
  <a class="brand" href="/">${config.shopName}</a>
  <nav>${categories.map((c) => html`<a href="/c/${c.slug}">${c.name}</a>`)}</nav>
  <a class="basketlink" href="/basket">Basket${basketCount ? html` <span class="pill">${basketCount}</span>` : ''}</a>
</div></header>
<main class="wrap">${flash ? html`<p class="flash">${flash}</p>` : ''}${body}</main>
<footer class="site"><div class="wrap">${config.shopName} · We ship within ${config.country} only.</div></footer>
</body></html>`;
}

function productCard(p) {
  return html`<a class="card" href="/p/${p.slug}">
    ${imageTag(p)}
    <h3>${p.name}</h3>
    <p class="price">${p.fromPrice === null ? '' : (p.variants.length > 1 ? 'from ' : '') + money(p.fromPrice)}</p>
    <p class="stock ${p.inStock ? (p.lowStock ? 'low' : 'ok') : 'out'}">${p.inStock ? (p.lowStock ? 'Almost gone' : 'In stock') : 'Sold out'}</p>
  </a>`;
}

export function homePage(categories, products) {
  const sections = categories.map((c) => {
    const items = products.filter((p) => p.category_slug === c.slug);
    if (!items.length) return '';
    return html`<section><h2><a href="/c/${c.slug}">${c.name}</a></h2><div class="grid">${items.map(productCard)}</div></section>`;
  });
  return html`<div class="hero"><h1>Loose-leaf tea, from our family to your cup.</h1>
    <p>Green, black, oolong and herbal teas, plus a few teapots and cups.</p></div>
    ${products.length ? sections : html`<p>The shop is being stocked. Please come back soon.</p>`}`;
}

export function categoryPage(category, products) {
  return html`<h1>${category.name}</h1>
    ${products.length ? html`<div class="grid">${products.map(productCard)}</div>` : html`<p>Nothing here at the moment.</p>`}`;
}

export function productPage(p, { error } = {}) {
  const sellable = p.variants.filter((v) => v.stock > 0);
  return html`<p class="crumbs"><a href="/">Shop</a> / <a href="/c/${p.category_slug}">${p.category_name}</a></p>
  <article class="product">
    <div>${imageTag(p, 'big')}</div>
    <div>
      <h1>${p.name}</h1>
      ${error ? html`<p class="error">${error}</p>` : ''}
      <p class="desc">${p.description}</p>
      ${p.variants.length === 0 ? html`<p class="stock out">Not available at the moment.</p>` : html`
      <form method="post" action="/basket/add" class="buy">
        <table class="variants">${p.variants.map((v) => html`<tr>
          <td>${p.sized ? html`<label><input type="radio" name="variant" value="${v.id}" required ${v.stock <= 0 ? 'disabled' : ''}
              ${sellable[0] && sellable[0].id === v.id ? 'checked' : ''}> ${v.label}</label>` : html`<input type="hidden" name="variant" value="${v.id}">`}</td>
          <td class="price">${money(v.price_cents)}</td>
          <td class="stock ${v.stock <= 0 ? 'out' : v.stock <= 5 ? 'low' : 'ok'}">${stockLabel(v)}</td></tr>`)}</table>
        ${sellable.length ? html`<label class="qty">Amount <input type="number" name="qty" value="1" min="1" max="20"></label>
          <button class="btn">Add to basket</button>` : html`<p class="stock out">Sold out</p>`}
      </form>`}
    </div>
  </article>`;
}

function summaryTable(priced) {
  return html`<table class="lines">
    ${priced.lines.map((l) => html`<tr><td>${l.title}</td><td class="num">${l.qty} × ${money(l.unit)}</td><td class="num">${money(l.total)}</td></tr>`)}
    <tr class="sub"><td colspan="2">Items</td><td class="num">${money(priced.subtotal)}</td></tr>
    <tr class="sub"><td colspan="2">Shipping (${config.country})</td><td class="num">${priced.shipping ? money(priced.shipping) : 'Free'}</td></tr>
    <tr class="total"><td colspan="2">Total</td><td class="num">${money(priced.total)}</td></tr>
  </table>`;
}

export function basketPage(priced) {
  if (!priced.lines.length) {
    return html`<h1>Your basket</h1>${priced.problems.map((p) => html`<p class="flash">${p}</p>`)}<p>Your basket is empty.</p><p><a class="btn" href="/">Look at our teas</a></p>`;
  }
  const missing = config.freeShippingFrom > 0 && priced.subtotal < config.freeShippingFrom
    ? config.freeShippingFrom - priced.subtotal : 0;
  return html`<h1>Your basket</h1>
    ${priced.problems.map((p) => html`<p class="flash">${p}</p>`)}
    <form method="post" action="/basket/update">
      <table class="lines">
        ${priced.lines.map((l) => html`<tr>
          <td><a href="/p/${l.slug}">${l.title}</a></td>
          <td class="num">${money(l.unit)}</td>
          <td><input type="number" name="qty_${l.variantId}" value="${l.qty}" min="0" max="${Math.min(20, l.stock)}" aria-label="Amount of ${l.title}"></td>
          <td class="num">${money(l.total)}</td></tr>`)}
      </table>
      <p><button class="btn secondary">Update amounts</button> <span class="hint">Set an amount to 0 to remove it.</span></p>
    </form>
    <table class="lines totals">
      <tr><td>Items</td><td class="num">${money(priced.subtotal)}</td></tr>
      <tr><td>Shipping (${config.country})</td><td class="num">${priced.shipping ? money(priced.shipping) : 'Free'}</td></tr>
      <tr class="total"><td>Total</td><td class="num">${money(priced.total)}</td></tr>
    </table>
    ${missing ? html`<p class="hint">Add ${money(missing)} more for free shipping.</p>` : ''}
    <p><a class="btn" href="/checkout">Go to checkout</a></p>`;
}

export function checkoutPage(priced, values = {}, errors = {}, error) {
  const field = (name, label, { type = 'text', autocomplete = '', required = true } = {}) => html`
    <label>${label}<input type="${type}" name="${name}" value="${values[name] || ''}" autocomplete="${autocomplete}" ${required ? 'required' : ''}
      ${errors[name] ? 'aria-invalid="true"' : ''}></label>${errors[name] ? html`<p class="error">${errors[name]}</p>` : ''}`;
  return html`<h1>Checkout</h1>
  ${error ? html`<p class="error">${error}</p>` : ''}
  <div class="two">
  <form method="post" action="/checkout" class="form">
    <h2>Where should we send it?</h2>
    ${field('name', 'Full name', { autocomplete: 'name' })}
    ${field('email', 'Email (for your confirmation)', { type: 'email', autocomplete: 'email' })}
    ${field('address1', 'Street and number', { autocomplete: 'address-line1' })}
    ${field('address2', 'Address line 2 (optional)', { autocomplete: 'address-line2', required: false })}
    <div class="row">${field('postal_code', 'Postal code', { autocomplete: 'postal-code' })}${field('city', 'City', { autocomplete: 'address-level2' })}</div>
    <label class="check"><input type="checkbox" name="country_ok" ${values.country_ok ? 'checked' : ''}> This address is in ${config.country}. We ship only there.</label>
    ${errors.country_ok ? html`<p class="error">${errors.country_ok}</p>` : ''}
    <label>Note for us (optional)<textarea name="note" rows="2" maxlength="500">${values.note || ''}</textarea></label>
    <button class="btn">Continue to payment</button>
  </form>
  <aside><h2>Your order</h2>${summaryTable(priced)}<p><a href="/basket">Change basket</a></p></aside>
  </div>`;
}

export function orderPage(order, { notice, canPay } = {}) {
  const intro = {
    paid: html`<p class="ok-box">Thank you! We have your payment and sent a confirmation to <strong>${order.email}</strong>.</p>`,
    shipped: html`<p class="ok-box">Your order is on its way${order.shipped_at ? ' (shipped ' + dateTime(order.shipped_at) + ')' : ''}.</p>`,
    awaiting_payment: html`<p class="flash">This order is not paid yet.</p>`,
    cancelled: html`<p class="flash">This order was cancelled and nothing was charged.</p>`,
  }[order.status];
  return html`<h1>Order ${order.number}</h1>${notice ? html`<p class="flash">${notice}</p>` : ''}${intro}
    <table class="lines">
      ${order.items.map((i) => html`<tr><td>${i.product_name}${i.variant_label ? ` (${i.variant_label})` : ''}</td>
        <td class="num">${i.qty} × ${money(i.unit_price_cents, order.currency)}</td><td class="num">${money(i.unit_price_cents * i.qty, order.currency)}</td></tr>`)}
      <tr class="sub"><td colspan="2">Shipping</td><td class="num">${order.shipping_cents ? money(order.shipping_cents, order.currency) : 'Free'}</td></tr>
      <tr class="total"><td colspan="2">Total</td><td class="num">${money(order.total_cents, order.currency)}</td></tr>
    </table>
    <p class="addr">${order.name}<br>${order.address1}<br>${order.address2 ? html`${order.address2}<br>` : ''}${order.postal_code} ${order.city}<br>${order.country}</p>
    ${canPay ? html`<form method="post" action="/order/${order.token}/pay" class="inline"><button class="btn">Pay now</button></form>
      <form method="post" action="/order/${order.token}/cancel" class="inline"><button class="btn secondary">Cancel order</button></form>` : ''}
    <p><a href="/">Back to the shop</a></p>`;
}

export function mockPayPage(order) {
  return html`<h1>Test payment</h1>
    <p class="flash">This is the pretend payment page of test mode. No real money is used.</p>
    <p>Order ${order.number}: <strong>${money(order.total_cents, order.currency)}</strong></p>
    <form method="post" class="inline"><input type="hidden" name="result" value="paid"><button class="btn">Pay (pretend)</button></form>
    <form method="post" class="inline"><input type="hidden" name="result" value="failed"><button class="btn secondary">Payment fails</button></form>`;
}

export function messagePage(title, text) {
  return html`<h1>${title}</h1><p>${text}</p><p><a href="/">Back to the shop</a></p>`;
}

// ---------- back office ----------

export function adminLayout({ title, body, admin, csrf, counts, flash }) {
  return layout({
    title: `${title} · Back office`, admin: true,
    body: html`<div class="adminbar"><nav>
        <a href="/admin">Orders${counts && counts.fresh ? html` <span class="pill">${counts.fresh} new</span>` : ''}</a>
        <a href="/admin/products">Products</a>
      </nav><form method="post" action="/admin/logout" class="inline"><input type="hidden" name="_csrf" value="${csrf}">
        <span class="hint">${admin.email}</span> <button class="linklike">Log out</button></form></div>
      ${flash ? html`<p class="flash">${flash}</p>` : ''}${body}`,
  });
}

export function loginPage(error) {
  return html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex"><title>Log in · ${config.shopName}</title><link rel="stylesheet" href="/static/style.css"></head>
  <body><main class="wrap narrow"><h1>${config.shopName} back office</h1>
  ${error ? html`<p class="error">${error}</p>` : ''}
  <form method="post" action="/admin/login" class="form">
    <label>Email<input type="email" name="email" required autocomplete="username" autofocus></label>
    <label>Password<input type="password" name="password" required autocomplete="current-password"></label>
    <button class="btn">Log in</button></form></main></body></html>`;
}

const FILTERS = [['open', 'To ship'], ['shipped', 'Shipped'], ['unpaid', 'Unpaid'], ['all', 'All']];

export function adminOrdersPage(orders, filter, counts) {
  return html`<h1>Orders</h1>
    <p class="tabs">${FILTERS.map(([k, label]) => html`<a href="/admin?show=${k}" class="${k === filter ? 'on' : ''}">${label}${k === 'open' && counts.open ? ` (${counts.open})` : ''}</a>`)}</p>
    ${orders.length ? html`<table class="data"><thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead>
      <tbody>${orders.map((o) => html`<tr class="${o.status === 'paid' && !o.seen ? 'fresh' : ''}">
        <td><a href="/admin/orders/${o.id}">${o.number}</a>${o.status === 'paid' && !o.seen ? html` <span class="pill">new</span>` : ''}</td>
        <td>${dateTime(o.paid_at || o.created_at)}</td><td>${o.name}<br><span class="hint">${o.city}</span></td>
        <td class="num">${money(o.total_cents, o.currency)}</td><td>${statusText(o.status)}</td></tr>`)}</tbody></table>`
    : html`<p>No orders here.</p>`}`;
}

export function adminOrderPage(o, csrf) {
  return html`<p><a href="/admin">← Orders</a></p><h1>Order ${o.number} <span class="status s-${o.status}">${statusText(o.status)}</span></h1>
    <div class="two"><div>
      <h2>Ship to</h2>
      <p class="addr">${o.name}<br>${o.address1}<br>${o.address2 ? html`${o.address2}<br>` : ''}${o.postal_code} ${o.city}<br>${o.country}</p>
      <p>${o.email}</p>
      ${o.note ? html`<h2>Note</h2><p class="addr">${o.note}</p>` : ''}
      <p class="hint">Ordered ${dateTime(o.created_at)}${o.paid_at ? ', paid ' + dateTime(o.paid_at) : ''}${o.shipped_at ? ', shipped ' + dateTime(o.shipped_at) : ''}</p>
    </div><div>
      <h2>Items</h2>
      <table class="lines">${o.items.map((i) => html`<tr><td>${i.product_name}${i.variant_label ? ` (${i.variant_label})` : ''}</td>
        <td class="num">${i.qty} × ${money(i.unit_price_cents, o.currency)}</td></tr>`)}
        <tr class="sub"><td>Shipping</td><td class="num">${money(o.shipping_cents, o.currency)}</td></tr>
        <tr class="total"><td>Total</td><td class="num">${money(o.total_cents, o.currency)}</td></tr></table>
      ${o.status === 'paid' ? html`<form method="post" action="/admin/orders/${o.id}/ship"><input type="hidden" name="_csrf" value="${csrf}">
        <button class="btn">Mark as shipped (and tell the customer)</button></form>` : ''}
    </div></div>`;
}

export function adminProductsPage(products, csrf) {
  return html`<h1>Products</h1><p><a class="btn" href="/admin/products/new">Add a product</a></p>
    <table class="data"><thead><tr><th></th><th>Name</th><th>Kind</th><th>Prices &amp; stock</th><th></th></tr></thead><tbody>
    ${products.map((p) => html`<tr class="${p.active ? '' : 'hidden'}">
      <td class="thumb">${imageTag(p, 'small')}</td>
      <td><a href="/admin/products/${p.id}">${p.name}</a>${p.active ? '' : html` <span class="pill grey">hidden</span>`}</td>
      <td>${p.category_name}</td>
      <td>${p.variants.filter((v) => v.active).map((v) => html`<div>${v.label ? v.label + ': ' : ''}${money(v.price_cents)}, <span class="${v.stock <= 0 ? 'out' : v.stock <= 5 ? 'low' : ''}">${v.stock} in stock</span></div>`)}</td>
      <td><form method="post" action="/admin/products/${p.id}/${p.active ? 'hide' : 'show'}" class="inline"><input type="hidden" name="_csrf" value="${csrf}">
        <button class="btn secondary small">${p.active ? 'Hide' : 'Show again'}</button></form></td></tr>`)}
    </tbody></table>`;
}

export function adminProductForm({ product, categories, csrf, error, values }) {
  const p = product || {};
  const v = values || {};
  const selectedCat = v.categoryId ?? p.category_id ?? categories[0].id;
  const cat = categories.find((c) => Number(c.id) === Number(selectedCat));
  const variants = p.variants || [];
  const byGrams = (g) => variants.find((x) => x.grams === g);
  const single = variants.find((x) => x.active) || variants[0];
  const row = (g) => {
    const e = byGrams(g);
    const vr = v.variants?.find((x) => Number(x.grams) === g);
    return html`<tr><td>${g} g<input type="hidden" name="grams" value="${g}"></td>
      <td><input name="price_${g}" value="${vr ? vr.price : e ? priceInput(e.price_cents) : ''}" inputmode="decimal" placeholder="e.g. 8.90" aria-label="Price ${g} g"></td>
      <td><input name="stock_${g}" value="${vr ? vr.stock : e ? e.stock : ''}" inputmode="numeric" placeholder="0" aria-label="Stock ${g} g"></td>
      <td><input type="checkbox" name="active_${g}" ${(vr ? vr.active : e ? e.active : !p.id) ? 'checked' : ''} aria-label="Sell ${g} g"></td></tr>`;
  };
  return html`<p><a href="/admin/products">← Products</a></p><h1>${p.id ? `Edit ${p.name}` : 'Add a product'}</h1>
  ${error ? html`<p class="error">${error}</p>` : ''}
  <form method="post" action="/admin/products${p.id ? '/' + p.id : ''}" enctype="multipart/form-data" class="form wide">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>Name<input name="name" value="${v.name ?? p.name ?? ''}" required maxlength="120"></label>
    <label>Kind<select name="categoryId" id="kind" data-ware="${categories.find((c) => c.slug === 'teaware')?.id}">${categories.map((c) => html`<option value="${c.id}" ${Number(c.id) === Number(selectedCat) ? 'selected' : ''}>${c.name}</option>`)}</select></label>
    <p class="hint">Teas are sold in 50 g, 100 g and 250 g. Teapots and cups have one price.</p>
    <label>Short text<textarea name="description" rows="5" maxlength="4000">${v.description ?? p.description ?? ''}</textarea></label>
    <label>Photo ${p.image ? html`<span class="hint">(there is one; choose a file to replace it)</span>` : ''}
      <input type="file" name="image" accept="image/jpeg,image/png,image/webp"></label>
    ${p.image ? html`<p>${imageTag(p, 'small')}</p>` : ''}
    <fieldset id="ware-fields" ${cat && cat.slug === 'teaware' ? '' : 'class="off"'}><legend>Price and stock</legend>
      <label>Price<input name="price" value="${v.variants?.[0]?.price ?? (single && !p.sized ? priceInput(single.price_cents) : '')}" inputmode="decimal" placeholder="e.g. 24.00"></label>
      <label>In stock<input name="stock" value="${v.variants?.[0]?.stock ?? (single && !p.sized ? single.stock : '')}" inputmode="numeric" placeholder="0"></label>
    </fieldset>
    <fieldset id="tea-fields" ${cat && cat.slug === 'teaware' ? 'class="off"' : ''}><legend>Sizes, prices and stock</legend>
      <table class="data"><thead><tr><th>Size</th><th>Price</th><th>In stock</th><th>Sell</th></tr></thead><tbody>${SIZES.map(row)}</tbody></table>
    </fieldset>
    <label class="check"><input type="checkbox" name="active" ${(v.active ?? (p.id ? p.active : true)) ? 'checked' : ''}> Show in the shop (untick to hide it)</label>
    <button class="btn">Save</button>
  </form><script src="/static/admin.js"></script>`;
}
