import { esc, money } from './web.js';
import { config } from './config.js';
import { sizeLabel } from './store.js';

export function layout(title, content, { basketCount = 0, cats = [], admin = false, flash = '' } = {}) {
  const nav = admin
    ? `<a href="/admin">Orders</a><a href="/admin/products">Products</a><a href="/">View shop</a>
       <form method="post" action="/admin/logout" class="inline"><button class="link">Log out</button></form>`
    : `${cats.map((c) => `<a href="/category/${esc(c.slug)}">${esc(c.name)}</a>`).join('')}
       <a href="/basket" class="basket">Basket (${basketCount})</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(config.storeName)}</title><link rel="stylesheet" href="/static/style.css"></head>
<body class="${admin ? 'admin' : ''}">
<header><a class="logo" href="${admin ? '/admin' : '/'}">🍃 ${esc(config.storeName)}${admin ? ' · back office' : ''}</a><nav>${nav}</nav></header>
<main>${flash ? `<p class="flash">${esc(flash)}</p>` : ''}${content}</main>
<footer>${esc(config.storeName)} · we ship inside the country only</footer></body></html>`;
}

export const productImage = (p, cls = '') =>
  p.image ? `<img class="${cls}" src="/uploads/${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">`
          : `<div class="${cls} noimg" role="img" aria-label="No photo">🫖</div>`;

export const stockBadge = (inStock) => (inStock ? '<span class="stock in">In stock</span>' : '<span class="stock out">Out of stock</span>');

export function productCard(p) {
  return `<a class="card" href="/product/${p.id}">${productImage(p)}<h3>${esc(p.name)}</h3>
    <p class="price">${p.sized ? 'from ' : ''}${money(p.fromCents)}</p>${stockBadge(p.inStock)}</a>`;
}

export function homePage(groups) {
  return `<section class="hero"><h1>Loose-leaf tea, from our family to yours</h1>
    <p>Green, black, oolong and herbal teas — plus a few teapots and cups.</p></section>` +
    groups.map((g) => `<section><h2><a href="/category/${esc(g.cat.slug)}">${esc(g.cat.name)}</a></h2>
      <div class="grid">${g.products.map(productCard).join('') || '<p class="muted">Nothing here right now.</p>'}</div></section>`).join('');
}

export function categoryPage(cat, products) {
  return `<h1>${esc(cat.name)}</h1><div class="grid">${products.map(productCard).join('') || '<p class="muted">Nothing here right now.</p>'}</div>`;
}

export function productPage(p) {
  const options = p.variants.map((v) => {
    const label = [sizeLabel(v.size_g), money(v.price_cents)].filter(Boolean).join(' — ');
    return `<option value="${v.id}" ${v.stock > 0 ? '' : 'disabled'}>${esc(label)}${v.stock > 0 ? '' : ' (out of stock)'}</option>`;
  }).join('');
  const first = p.variants.find((v) => v.stock > 0);
  const form = p.inStock ? `<form method="post" action="/basket/add" class="buy">
      ${p.variants.length > 1 || p.sized ? `<label>Size <select name="variant">${options}</select></label>`
        : `<input type="hidden" name="variant" value="${first.id}"><p class="price big">${money(first.price_cents)}</p>`}
      <label>Quantity <input type="number" name="qty" value="1" min="1" max="20"></label>
      <button class="btn">Add to basket</button></form>` : '<p class="muted">Sorry, this is out of stock for now.</p>';
  return `<p><a href="/category/${esc(p.category_slug)}">← ${esc(p.category_name)}</a></p>
    <div class="product">${productImage(p, 'big')}<div><h1>${esc(p.name)}</h1>${stockBadge(p.inStock)}
    <p class="desc">${esc(p.description).replace(/\n/g, '<br>')}</p>${form}</div></div>`;
}

export function basketPage(items, t) {
  if (!items.length) return '<h1>Your basket</h1><p>It is empty. <a href="/">Have a look at our teas.</a></p>';
  const rows = items.map((i) => `<tr><td>${esc(i.name)} ${sizeLabel(i.size_g)}${i.short ? `<br><small class="warn">Only ${i.qty} left in stock</small>` : ''}</td>
    <td>${money(i.price_cents)}</td>
    <td><input type="number" name="qty_${i.id}" value="${i.qty}" min="0" max="20"></td><td>${money(i.lineCents)}</td></tr>`).join('');
  return `<h1>Your basket</h1><form method="post" action="/basket/update"><table class="lines">
    <tr><th>Item</th><th>Price</th><th>Qty</th><th>Total</th></tr>${rows}</table>
    <p><button class="btn secondary">Update basket</button></p></form>${totalsBlock(t)}
    <p><a class="btn" href="/checkout">Go to checkout</a></p>`;
}

export function totalsBlock(t) {
  return `<table class="totals"><tr><td>Items</td><td>${money(t.subtotal)}</td></tr>
    <tr><td>Shipping (inside the country)</td><td>${t.shippingCents ? money(t.shippingCents) : 'Free'}</td></tr>
    <tr class="sum"><td>Total</td><td>${money(t.total)}</td></tr></table>
    ${t.shippingCents ? `<p class="muted">Free shipping from ${money(config.freeShippingOverCents)}.</p>` : ''}`;
}

export function checkoutPage(items, t, v = {}, error = '') {
  const f = (name, label, extra = '') => `<label>${label}<input name="${name}" value="${esc(v[name] ?? '')}" ${extra}></label>`;
  return `<h1>Checkout</h1>${error ? `<p class="flash error">${esc(error)}</p>` : ''}
  <div class="two"><form method="post" action="/checkout">
    <h2>Where should we send it?</h2>
    ${f('name', 'Full name', 'required autocomplete="name"')}
    ${f('email', 'Email (for your confirmation)', 'type="email" required autocomplete="email"')}
    ${f('address', 'Street and number', 'required autocomplete="street-address"')}
    ${f('postcode', 'Postcode', 'required autocomplete="postal-code"')}
    ${f('city', 'Town / city', 'required autocomplete="address-level2"')}
    <label>Country<input value="Inside the country only" disabled></label>
    ${f('phone', 'Phone (optional, for the courier)', 'type="tel"')}
    <label>Note (optional)<textarea name="note">${esc(v.note ?? '')}</textarea></label>
    <button class="btn">Continue to payment</button></form>
  <aside><h2>Your order</h2><ul>${items.map((i) => `<li>${i.qty} × ${esc(i.name)} ${sizeLabel(i.size_g)} — ${money(i.lineCents)}</li>`).join('')}</ul>
  ${totalsBlock(t)}</aside></div>`;
}

export function messagePage(h, body) { return `<h1>${esc(h)}</h1>${body}`; }
