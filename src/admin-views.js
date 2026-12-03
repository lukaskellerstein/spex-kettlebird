import { esc, money } from './web.js';
import { sizeLabel, SIZES } from './store.js';
import { productImage } from './views.js';

export const loginPage = (error = '') => `<h1>Back office</h1>${error ? `<p class="flash error">${esc(error)}</p>` : ''}
  <form method="post" action="/admin/login" class="narrow"><label>Name<input name="user" required autofocus></label>
  <label>Password<input name="password" type="password" required></label><button class="btn">Log in</button></form>`;

const stamp = (s) => (s ? esc(s.slice(0, 16)) : '');

export function ordersPage(orders, filter) {
  const tab = (f, label) => `<a class="tab ${filter === f ? 'on' : ''}" href="/admin?show=${f}">${label}</a>`;
  return `<h1>Orders</h1><p class="tabs">${tab('new', 'To ship')}${tab('shipped', 'Shipped')}${tab('all', 'All')}</p>
  <table class="lines"><tr><th>When</th><th>Who</th><th>Total</th><th>Status</th><th></th></tr>
  ${orders.map((o) => `<tr><td>${stamp(o.created_at)}</td><td>${esc(o.name)}</td><td>${money(o.total_cents)}</td>
    <td><span class="pill ${o.status}">${o.status}</span></td><td><a href="/admin/orders/${o.id}">Open</a></td></tr>`).join('')
    || '<tr><td colspan="5" class="muted">No orders here.</td></tr>'}</table>`;
}

export function orderDetail(o, items) {
  return `<p><a href="/admin">← Orders</a></p><h1>Order from ${esc(o.name)} <span class="pill ${o.status}">${o.status}</span></h1>
  <div class="two"><div><h2>Ship to</h2><p>${esc(o.name)}<br>${esc(o.address)}<br>${esc(o.postcode)} ${esc(o.city)}</p>
  <p>Email: <a href="mailto:${esc(o.email)}">${esc(o.email)}</a>${o.phone ? `<br>Phone: ${esc(o.phone)}` : ''}</p>
  ${o.note ? `<p><b>Note:</b> ${esc(o.note)}</p>` : ''}
  <p class="muted">Placed ${stamp(o.created_at)}${o.paid_at ? ` · paid ${stamp(o.paid_at)}` : ''}${o.shipped_at ? ` · shipped ${stamp(o.shipped_at)}` : ''}<br>Ref ${esc(o.public_id)}</p></div>
  <div><h2>Items</h2><table class="lines">${items.map((i) => `<tr><td>${i.qty} × ${esc(i.name)} ${sizeLabel(i.size_g)}</td><td>${money(i.qty * i.unit_cents)}</td></tr>`).join('')}
  <tr><td>Shipping</td><td>${money(o.shipping_cents)}</td></tr><tr class="sum"><td>Total</td><td>${money(o.total_cents)}</td></tr></table>
  ${o.status === 'paid' ? `<form method="post" action="/admin/orders/${o.id}/ship"><button class="btn">Mark as shipped (emails the customer)</button></form>` : ''}
  </div></div>`;
}

export function productsPage(products) {
  return `<h1>Products</h1><p><a class="btn" href="/admin/products/new">+ Add a product</a></p>
  <table class="lines"><tr><th></th><th>Name</th><th>Kind</th><th>Price / stock</th><th></th></tr>
  ${products.map((p) => `<tr class="${p.hidden ? 'dim' : ''}"><td>${productImage(p, 'thumb')}</td><td>${esc(p.name)}${p.hidden ? ' <span class="pill cancelled">hidden</span>' : ''}</td>
   <td>${esc(p.category_name)}</td><td>${p.variants.map((v) => `${sizeLabel(v.size_g) || 'each'}: ${money(v.price_cents)} · ${v.stock} left`).join('<br>')}</td>
   <td><a href="/admin/products/${p.id}">Edit</a></td></tr>`).join('')}</table>`;
}

export function productForm(p, cats, error = '') {
  const isNew = !p.id;
  const catOpts = cats.map((c) => `<option value="${c.id}" data-tea="${c.is_tea}" ${c.id === p.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const euros = (c) => (c == null ? '' : (c / 100).toFixed(2));
  const byAmount = Object.fromEntries((p.variants ?? []).map((v) => [v.size_g ?? 0, v]));
  const row = (label, key, v) => `<tr><td>${label}</td>
    <td><input name="price_${key}" type="number" step="0.01" min="0" value="${euros(v?.price_cents)}" placeholder="price"></td>
    <td><input name="stock_${key}" type="number" min="0" step="1" value="${v?.stock ?? ''}" placeholder="in stock"></td></tr>`;
  return `<p><a href="/admin/products">← Products</a></p><h1>${isNew ? 'Add a product' : 'Edit ' + esc(p.name)}</h1>
  ${error ? `<p class="flash error">${esc(error)}</p>` : ''}
  <form method="post" enctype="multipart/form-data" action="/admin/products/${isNew ? 'new' : p.id}" class="narrow">
   <label>Name<input name="name" value="${esc(p.name ?? '')}" required></label>
   <label>Kind<select name="category_id" id="cat">${catOpts}</select></label>
   <label>Text<textarea name="description" rows="5">${esc(p.description ?? '')}</textarea></label>
   <label>Photo ${p.image ? `<br>${productImage(p, 'thumb')}` : ''}<input type="file" name="image" accept="image/jpeg,image/png,image/webp"></label>
   <fieldset id="plain"><legend>Price and stock</legend><table class="lines">${row('Each', '0', byAmount[0])}</table></fieldset>
   <fieldset id="sized"><legend>Prices and stock per size (leave a size empty to not sell it)</legend><table class="lines">
     ${SIZES.map((g) => row(`${g} g`, g, byAmount[g])).join('')}</table></fieldset>
   <label class="check"><input type="checkbox" name="hidden" value="1" ${p.hidden ? 'checked' : ''}> Hide from the shop</label>
   <button class="btn">Save</button></form>
   <script>
    const cat=document.getElementById('cat'),sized=document.getElementById('sized'),plain=document.getElementById('plain');
    function sync(){const tea=cat.selectedOptions[0].dataset.tea==='1';sized.hidden=!tea;plain.hidden=tea;}
    cat.addEventListener('change',sync);sync();
   </script>`;
}
