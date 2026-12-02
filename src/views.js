import { CATEGORIES, TEA_CATEGORIES, SIZES } from './catalog.js';
import { money } from './mailer.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const CATEGORY_NAMES = { green: 'Green tea', black: 'Black tea', oolong: 'Oolong', herbal: 'Herbal', teapot: 'Teapots', cup: 'Cups' };
const cents = (n) => (n / 100).toFixed(2);

const CSS = `
:root{--ink:#2b2a26;--muted:#77736a;--leaf:#4d6b3a;--cream:#faf6ee;--line:#e4dccb}
*{box-sizing:border-box}body{margin:0;font:17px/1.55 Georgia,serif;color:var(--ink);background:var(--cream)}
a{color:var(--leaf)}header,footer{padding:1rem 1.25rem;border-bottom:1px solid var(--line)}footer{border:0;border-top:1px solid var(--line);color:var(--muted);font-size:.9rem;margin-top:3rem}
header{display:flex;flex-wrap:wrap;gap:1rem;align-items:baseline;justify-content:space-between}
header .brand{font-size:1.5rem;font-weight:bold;text-decoration:none;color:var(--ink)}
nav a{margin-right:1rem;text-decoration:none}main{max-width:62rem;margin:0 auto;padding:1.25rem}
h1,h2{font-weight:normal}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(14rem,1fr));gap:1.25rem}
.card{background:#fff;border:1px solid var(--line);border-radius:6px;overflow:hidden}.card .body{padding:.75rem 1rem}
.card img,.ph{width:100%;aspect-ratio:4/3;object-fit:cover;display:block;background:#ece4d2}
.price{font-weight:bold}.muted{color:var(--muted)}.out{color:#a33;font-size:.9rem}
button,.btn{font:inherit;background:var(--leaf);color:#fff;border:0;border-radius:4px;padding:.5rem 1rem;cursor:pointer;text-decoration:none;display:inline-block}
button.alt{background:#fff;color:var(--ink);border:1px solid var(--line)}button:disabled{opacity:.5}
label{display:block;margin:.75rem 0 .2rem}input,select,textarea{font:inherit;padding:.45rem;border:1px solid var(--line);border-radius:4px;width:100%;max-width:26rem;background:#fff}
input[type=checkbox],input[type=radio]{width:auto}textarea{max-width:40rem;min-height:7rem}
table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:.5rem;border-bottom:1px solid var(--line);vertical-align:top}
.err{background:#fbe9e7;border:1px solid #e3b4ad;padding:.6rem 1rem;border-radius:4px}.ok{background:#e9f3e4;border:1px solid #b9d3ae;padding:.6rem 1rem;border-radius:4px}
.row{display:flex;gap:.75rem;align-items:center;flex-wrap:wrap}.row input{width:7rem}.sizes{margin-top:.5rem}
`;

export function layout({ title, body, shopName, admin = false, basketCount = 0 }) {
  const nav = admin
    ? `<nav><a href="/admin">Orders</a><a href="/admin/products">Teas &amp; products</a><a href="/admin/settings">Settings</a><a href="/" >View shop</a></nav>
       <form method="post" action="/admin/logout"><button class="alt">Log out</button></form>`
    : `<nav>${TEA_CATEGORIES.concat(['teapot', 'cup']).map(c => `<a href="/c/${c}">${CATEGORY_NAMES[c]}</a>`).join('')}</nav>
       <a href="/basket">Basket${basketCount ? ` (${basketCount})` : ''}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — ${esc(shopName)}</title><style>${CSS}</style></head><body>
<header><a class="brand" href="${admin ? '/admin' : '/'}">${esc(shopName)}${admin ? ' · back office' : ''}</a>${nav}</header>
<main>${body}</main><footer>${esc(shopName)} · loose-leaf tea${admin ? '' : ''}</footer></body></html>`;
}

const photo = (p) => p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">` : '<div class="ph"></div>';

function priceText(p, currency) {
  const prices = p.variants.map(v => v.priceCents);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  return lo === hi ? money(lo, currency) : `from ${money(lo, currency)}`;
}

export function productCard(p, currency) {
  return `<a class="card" href="/p/${p.id}" style="text-decoration:none;color:inherit">${photo(p)}<div class="body">
    <div>${esc(p.name)}</div><div class="price">${priceText(p, currency)}</div>
    ${p.inStock ? '' : '<div class="out">Out of stock</div>'}</div></a>`;
}

export function homePage({ groups, currency, category }) {
  const sections = groups.filter(g => g.products.length).map(g =>
    `<h2><a href="/c/${g.category}">${CATEGORY_NAMES[g.category]}</a></h2><div class="grid">${g.products.map(p => productCard(p, currency)).join('')}</div>`).join('');
  const head = category ? `<h1>${CATEGORY_NAMES[category]}</h1>` : '<h1>Loose-leaf tea, from our family to your cup</h1>';
  return head + (sections || '<p class="muted">Nothing here yet.</p>');
}

export function productPage(p, currency) {
  const single = p.variants.length === 1;
  const options = p.variants.map((v, i) => {
    const out = v.stock < 1;
    const label = `${v.label || 'Price'} — ${money(v.priceCents, currency)}${out ? ' — Out of stock' : v.stock <= 3 ? ` — only ${v.stock} left` : ''}`;
    return single ? '' : `<label style="margin:.3rem 0"><input type="radio" name="variantId" value="${v.id}" ${out ? 'disabled' : i === p.variants.findIndex(x => x.stock > 0) ? 'checked' : ''}> ${esc(label)}</label>`;
  }).join('');
  const v0 = p.variants[0];
  const form = !p.inStock
    ? '<p class="out">Out of stock</p>'
    : `<form method="post" action="/basket/add">${single ? `<input type="hidden" name="variantId" value="${v0.id}"><p class="price">${money(v0.priceCents, currency)}</p>` : `<div class="sizes">${options}</div>`}
       <label>Quantity <input type="number" name="qty" value="1" min="1" max="20" style="width:5rem"></label><p><button>Add to basket</button></p></form>`;
  return `<p><a href="/c/${p.category}">← ${CATEGORY_NAMES[p.category]}</a></p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(18rem,1fr));gap:2rem"><div>${photo(p)}</div>
    <div><h1>${esc(p.name)}</h1><p style="white-space:pre-line">${esc(p.description)}</p>${form}</div></div>`;
}

export function basketPage({ priced, currency, error, country }) {
  if (!priced) return `<h1>Your basket</h1>${error ? `<p class="err">${esc(error)}</p>` : ''}<p>Your basket is empty. <a href="/">Have a look at our teas.</a></p>`;
  const rows = priced.lines.map(l => `<tr><td>${esc(l.name)}${l.label ? ` <span class="muted">${esc(l.label)}</span>` : ''}</td>
    <td>${money(l.unitCents, currency)}</td>
    <td><form method="post" action="/basket/update" class="row"><input type="hidden" name="variantId" value="${l.variantId}">
      <input type="number" name="qty" value="${l.qty}" min="0" max="20" style="width:5rem"><button class="alt">Update</button></form></td>
    <td>${money(l.lineCents, currency)}</td></tr>`).join('');
  return `<h1>Your basket</h1>${error ? `<p class="err">${esc(error)}</p>` : ''}
    <table><tr><th>Tea</th><th>Price</th><th>Quantity</th><th>Total</th></tr>${rows}
    <tr><td colspan="3">Shipping (within ${esc(country)} only)</td><td>${money(priced.shippingCents, currency)}</td></tr>
    <tr><td colspan="3"><b>Total</b></td><td><b>${money(priced.totalCents, currency)}</b></td></tr></table>
    <p><a class="btn" href="/checkout">Go to checkout</a></p>`;
}

export function checkoutPage({ priced, currency, error, values = {}, country }) {
  const f = (name, label, type = 'text', extra = '') =>
    `<label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${esc(values[name] ?? '')}" required ${extra}>`;
  return `<h1>Checkout</h1>${error ? `<p class="err">${esc(error)}</p>` : ''}
    <p>${priced.lines.map(l => `${l.qty} × ${esc(l.name)}${l.label ? ' ' + esc(l.label) : ''}`).join(', ')} — <b>${money(priced.totalCents, currency)}</b> incl. shipping.</p>
    <form method="post" action="/checkout">
    ${f('name', 'Your name', 'text', 'autocomplete="name"')}${f('email', 'Email (we send the confirmation here)', 'email', 'autocomplete="email"')}
    ${f('address', 'Street and number', 'text', 'autocomplete="street-address"')}${f('postcode', 'Postcode', 'text', 'autocomplete="postal-code"')}${f('city', 'Town / city', 'text', 'autocomplete="address-level2"')}
    <p class="muted">We ship only within ${esc(country)}.</p>
    <p><button>Continue to payment</button></p></form>`;
}

export function thanksPage(order, currency) {
  const paid = order.status !== 'pending' && order.status !== 'cancelled';
  return paid
    ? `<h1>Thank you!</h1><p class="ok">Order #${order.id} is paid. A confirmation is on its way to ${esc(order.email)}.</p><p>Total: ${money(order.totalCents, currency)}</p>`
    : order.status === 'cancelled'
      ? '<h1>Order cancelled</h1><p>This order was not completed. <a href="/">Back to the shop</a>.</p>'
      : `<meta http-equiv="refresh" content="4"><h1>Almost there</h1><p>We are waiting for the payment to be confirmed. This page refreshes by itself.</p>`;
}

export function fakePayPage(order, currency) {
  return `<h1>Test payment</h1><p class="err">Payments are in <b>test mode</b>: no real money moves. Set the Stripe keys to take real payments.</p>
    <p>Order #${order.id} — ${money(order.totalCents, currency)}</p>
    <form method="post"><button>Pretend to pay</button></form><p><a href="/cancelled/${esc(order.token)}">Cancel</a></p>`;
}

// ---------- back office ----------

export function loginPage(error) {
  return `<h1>Log in</h1>${error ? `<p class="err">${esc(error)}</p>` : ''}
    <form method="post" action="/admin/login"><label>Name</label><input name="user" autocomplete="username" required>
    <label>Password</label><input name="password" type="password" autocomplete="current-password" required><p><button>Log in</button></p></form>`;
}

export function adminOrdersPage({ paid, shipped, currency }) {
  const addr = (o) => `${esc(o.name)}<br>${esc(o.address)}<br>${esc(o.postcode)} ${esc(o.city)}<br><span class="muted">${esc(o.email)}</span>`;
  const items = (o) => o.items.map(i => `${i.qty} × ${esc(i.name)}${i.label ? ' ' + esc(i.label) : ''}`).join('<br>');
  const newRows = paid.map(o => `<tr><td>#${o.id}<br><span class="muted">${esc((o.paidAt ?? '').slice(0, 16).replace('T', ' '))}</span></td><td>${addr(o)}</td><td>${items(o)}</td>
    <td>${money(o.totalCents, currency)}</td><td><form method="post" action="/admin/orders/${o.id}/ship"><button>Mark as shipped</button></form></td></tr>`).join('');
  const doneRows = shipped.slice(0, 30).map(o => `<tr><td>#${o.id}</td><td>${addr(o)}</td><td>${items(o)}</td><td>${money(o.totalCents, currency)}</td><td class="muted">shipped ${esc((o.shippedAt ?? '').slice(0, 10))}</td></tr>`).join('');
  return `<h1>New orders</h1>${paid.length ? `<table><tr><th>Order</th><th>Ship to</th><th>Items</th><th>Total</th><th></th></tr>${newRows}</table>` : '<p class="muted">No new orders. 🍵</p>'}
    <h2>Shipped</h2>${shipped.length ? `<table>${doneRows}</table>` : '<p class="muted">Nothing shipped yet.</p>'}`;
}

export function adminProductsPage(products, currency) {
  const rows = products.map(p => `<tr><td><a href="/admin/products/${p.id}">${esc(p.name)}</a>${p.hidden ? ' <span class="muted">(hidden)</span>' : ''}</td>
    <td>${CATEGORY_NAMES[p.category]}</td><td>${p.variants.map(v => `${v.label ? esc(v.label) + ': ' : ''}${money(v.priceCents, currency)} · ${v.stock} in stock`).join('<br>')}</td></tr>`).join('');
  return `<h1>Teas &amp; products</h1><p><a class="btn" href="/admin/products/new">Add a product</a></p>
    <table><tr><th>Name</th><th>Kind</th><th>Prices &amp; stock</th></tr>${rows}</table>`;
}

export function adminProductForm({ product, error, values }) {
  const p = values ?? product ?? { name: '', category: 'green', description: '', image: '', hidden: false, variants: [{ label: '', priceCents: 0, stock: 0 }] };
  const sized = p.sized ?? (p.variants.length > 1 || (p.variants[0]?.label ?? '') !== '');
  const vs = (i) => p.variants.find(v => v.label === SIZES[i]) ?? (sized ? undefined : undefined);
  const single = p.variants[0] ?? { priceCents: 0, stock: 0 };
  const sizeRow = (i) => { const v = vs(i); return `<div class="row"><b style="width:4.5rem">${SIZES[i]}</b>
    <input type="hidden" name="id_${i}" value="${v?.id ?? ''}">
    <label style="margin:0">Price <input name="price_${i}" inputmode="decimal" value="${v ? cents(v.priceCents) : ''}"></label>
    <label style="margin:0">Stock <input name="stock_${i}" type="number" min="0" value="${v?.stock ?? 0}"></label></div>`; };
  const action = product ? `/admin/products/${product.id}` : '/admin/products';
  return `<h1>${product ? 'Edit' : 'New'} product</h1>${error ? `<p class="err">${esc(error)}</p>` : ''}
  <form method="post" action="${action}">
    <label>Name</label><input name="name" value="${esc(p.name)}" required>
    <label>Kind</label><select name="category" id="cat">${CATEGORIES.map(c => `<option value="${c}" ${c === p.category ? 'selected' : ''}>${CATEGORY_NAMES[c]}</option>`).join('')}</select>
    <label>Text</label><textarea name="description">${esc(p.description)}</textarea>
    <label>Photo</label><input type="hidden" name="image" id="image" value="${esc(p.image)}">
    <div id="preview">${p.image ? `<img src="${esc(p.image)}" alt="" style="max-width:12rem">` : ''}</div>
    <input type="file" id="file" accept="image/jpeg,image/png,image/webp"><span class="muted" id="upmsg"></span>
    <div id="sizebox"><label><input type="checkbox" name="sizes" id="sizes" ${sized ? 'checked' : ''}> Sell in three sizes (50 g, 100 g, 250 g)</label></div>
    <div id="one"><div class="row"><input type="hidden" name="id_one" value="${sized ? '' : (p.variants[0]?.id ?? '')}">
      <label style="margin:0">Price <input name="price_one" inputmode="decimal" value="${cents(single.priceCents)}"></label>
      <label style="margin:0">Stock <input name="stock_one" type="number" min="0" value="${single.stock}"></label></div></div>
    <div id="many">${[0, 1, 2].map(sizeRow).join('')}<p class="muted">Leave the price of a size empty if you do not sell that size.</p></div>
    <label><input type="checkbox" name="hidden" ${p.hidden ? 'checked' : ''}> Hide this product from the shop</label>
    <p><button>Save</button> <a href="/admin/products">Cancel</a></p>
  </form>
  <script>
  const cat=document.getElementById('cat'),sizes=document.getElementById('sizes');
  function sync(){const tea=['green','black','oolong','herbal'].includes(cat.value);
    document.getElementById('sizebox').style.display=tea?'':'none';
    const many=tea&&sizes.checked;document.getElementById('many').style.display=many?'':'none';document.getElementById('one').style.display=many?'none':'';}
  cat.onchange=sync;sizes.onchange=sync;sync();
  document.getElementById('file').onchange=async e=>{const f=e.target.files[0];if(!f)return;const m=document.getElementById('upmsg');m.textContent=' uploading…';
    const r=await fetch('/admin/upload',{method:'POST',headers:{'Content-Type':f.type},body:f});
    if(!r.ok){m.textContent=' '+(await r.text());return}const j=await r.json();
    document.getElementById('image').value=j.path;document.getElementById('preview').innerHTML='<img src="'+j.path+'" style="max-width:12rem" alt="">';m.textContent=' done — press Save';};
  </script>`;
}

export function adminSettingsPage({ shippingCents, currency, saved }) {
  return `<h1>Settings</h1>${saved ? '<p class="ok">Saved.</p>' : ''}<form method="post" action="/admin/settings">
    <label>Shipping price per order (${esc(currency)})</label><input name="shipping" inputmode="decimal" value="${cents(shippingCents)}">
    <p><button>Save</button></p></form>`;
}
