import type { User } from '../auth.ts';
import { type Category, type ProductFull, sizesFor } from '../catalog.ts';
import { type Formatter, itemName, orderNumber, sizeLabel } from '../format.ts';
import { type Html, html } from '../html.ts';
import { type EmailRow, MAX_ATTEMPTS } from '../mail.ts';
import type { Order, OrderItem, OrderStatus } from '../orders.ts';
import { csrfField, notice } from './layout.ts';

export function loginPage(o: { email?: string; next?: string; error?: string; noUsers?: boolean }): Html {
  return html`<div class="login">
<h1>Log in</h1>
${o.error ? notice([o.error], 'error') : ''}
${o.noUsers
  ? notice([
      'Nobody can log in yet. On the server, in the store folder, run: npm run user add your@email.example',
    ])
  : ''}
<form method="post" action="/admin/login" class="form">
  <input type="hidden" name="next" value="${o.next ?? ''}">
  <label class="field"><span>Email</span><input type="email" name="email" value="${o.email ?? ''}" required autocomplete="username" autofocus></label>
  <label class="field"><span>Password</span><input type="password" name="password" required autocomplete="current-password"></label>
  <button class="primary">Log in</button>
</form>
</div>`;
}

// ---- Orders ----

const TABS: { status: OrderStatus; label: string }[] = [
  { status: 'paid', label: 'To ship' },
  { status: 'pending', label: 'Waiting for payment' },
  { status: 'shipped', label: 'Shipped' },
  { status: 'cancelled', label: 'Cancelled' },
];

const STATUS_LABEL: Record<OrderStatus, string> = {
  paid: 'Paid, to ship',
  pending: 'Waiting for payment',
  shipped: 'Shipped',
  cancelled: 'Cancelled',
};

const statusLabel = (o: Order): string =>
  o.status === 'cancelled' && o.refunded_at ? 'Cancelled, refunded' : STATUS_LABEL[o.status];

export function ordersPage(
  status: OrderStatus,
  orders: (Order & { items: OrderItem[] })[],
  counts: Record<OrderStatus, number>,
  fmt: Formatter,
): Html {
  const hint: Record<OrderStatus, string> = {
    paid: 'Paid orders, oldest first. Pack them, then mark them as shipped.',
    pending: 'The customer is on the payment page. The stock is reserved. If nobody pays within about 30 minutes, the order is cancelled and the stock goes back.',
    shipped: 'Newest first.',
    cancelled: 'The payment did not happen, or you cancelled and refunded the order. The stock went back. Newest first.',
  };
  return html`<h1>Orders</h1>
<nav class="tabs">${TABS.map(
    (t) => html`<a href="/admin/orders?status=${t.status}" class="${t.status === status ? 'active' : ''}">${t.label} <span class="count">${counts[t.status]}</span></a>`,
  )}</nav>
<p class="muted">${hint[status]}</p>
${orders.length
  ? html`<table class="list">
  <thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Items</th><th class="num">Total</th></tr></thead>
  <tbody>
  ${orders.map(
    (o) => html`<tr class="${o.problem ? 'problem' : ''}">
    <td><a href="/admin/orders/${o.id}"><strong>${orderNumber(o.id)}</strong></a></td>
    <td>${fmt.dateTime(o.created_at)}</td>
    <td>${o.name}<br><small class="muted">${o.city}</small></td>
    <td>${o.items.map((i) => html`${i.quantity} × ${itemName(i.product_name, i.size_grams)}<br>`)}${o.problem ? html`<strong class="error">Check this order</strong>` : ''}</td>
    <td class="num">${fmt.money(o.total)}${o.refunded_at ? html`<br><small class="muted">refunded</small>` : ''}</td>
  </tr>`,
  )}
  </tbody>
</table>`
  : html`<p class="empty">No orders here.</p>`}`;
}

export function orderDetailPage(
  order: Order,
  items: OrderItem[],
  emails: EmailRow[],
  fmt: Formatter,
  csrf: string,
  messages: string[],
  error = '',
): Html {
  return html`<p class="crumbs"><a href="/admin/orders?status=${order.status}">← ${STATUS_LABEL[order.status]}</a></p>
<h1>Order ${orderNumber(order.id)} <span class="badge ${order.status}">${statusLabel(order)}</span></h1>
${notice(messages)}
${error ? notice([error], 'error') : ''}
${order.problem ? notice([order.problem], 'error') : ''}
<div class="order-detail">
  <section>
    <h2>Ship to</h2>
    <address class="copy">${order.name}<br>${order.address1}<br>${order.address2 ? html`${order.address2}<br>` : ''}${order.postcode} ${order.city}<br>${fmt.countryName}</address>
    <p><a href="mailto:${order.email}">${order.email}</a>${order.phone ? html`<br>${order.phone}` : ''}</p>
    ${order.note ? html`<h3>Note from the customer</h3><p class="note">${order.note}</p>` : ''}
  </section>
  <section>
    <h2>Items</h2>
    <table class="summary">
      <tbody>${items.map(
        (i) => html`<tr><td>${i.quantity} ×</td><td>${itemName(i.product_name, i.size_grams)}</td><td class="num">${fmt.money(i.unit_price * i.quantity)}</td></tr>`,
      )}</tbody>
      <tfoot>
        <tr><td colspan="2">Items</td><td class="num">${fmt.money(order.subtotal)}</td></tr>
        <tr><td colspan="2">Shipping</td><td class="num">${order.shipping ? fmt.money(order.shipping) : 'Free'}</td></tr>
        <tr class="total"><td colspan="2">Total</td><td class="num">${fmt.money(order.total)}</td></tr>
      </tfoot>
    </table>
  </section>
</div>

${order.status === 'paid'
  ? html`<form method="post" action="/admin/orders/${order.id}/ship" class="ship form">
  ${csrfField(csrf)}
  <h2>Ship it</h2>
  <label class="field"><span>Tracking number or link <small class="muted">(optional, goes into the email)</small></span>
    <input type="text" name="tracking" maxlength="300"></label>
  <button class="primary">Mark as shipped and email the customer</button>
</form>

<details class="refund" ${error ? 'open' : ''}>
  <summary>Cancel and refund this order</summary>
  <form method="post" action="/admin/orders/${order.id}/refund" class="form">
    ${csrfField(csrf)}
    <p>Only for an order that you will not ship. The customer gets back the full amount, ${fmt.money(order.total)},
    and an email. The stock goes back. You cannot undo a refund.</p>
    <p class="muted small">To give back only a part of the money, refund it in the Stripe dashboard and keep the order.</p>
    <label class="check"><input type="checkbox" name="confirm" value="1" required>
      Yes, give ${fmt.money(order.total)} back to ${order.name}</label>
    <button class="danger">Cancel the order and refund</button>
  </form>
</details>`
  : ''}

<h2>History</h2>
<ul class="history">
  <li>Ordered: ${fmt.dateTime(order.created_at)}</li>
  ${order.paid_at ? html`<li>Paid: ${fmt.dateTime(order.paid_at)}</li>` : ''}
  ${order.shipped_at ? html`<li>Shipped: ${fmt.dateTime(order.shipped_at)}${order.tracking ? html` (tracking: ${order.tracking})` : ''}</li>` : ''}
  ${order.cancelled_at ? html`<li>Cancelled: ${fmt.dateTime(order.cancelled_at)}</li>` : ''}
  ${order.refunded_at
    ? html`<li>Refunded: ${fmt.dateTime(order.refunded_at)}, ${fmt.money(order.total)}${order.refund_ref ? html` <code>${order.refund_ref}</code>` : ''}</li>`
    : ''}
  <li>Payment: ${order.payment_provider}${order.payment_ref ? html` <code>${order.payment_ref}</code>` : ''}</li>
</ul>

<h2>Emails</h2>
${emails.length
  ? html`<table class="list">
  <thead><tr><th>Email</th><th>To</th><th>Status</th><th></th></tr></thead>
  <tbody>${emails.map(
    (e) => html`<tr>
    <td>${e.subject}</td><td>${e.to_addr}</td>
    <td>${e.sent_at
      ? html`Sent ${fmt.dateTime(e.sent_at)}`
      : e.attempts >= MAX_ATTEMPTS
        ? html`<strong class="error">Failed</strong><br><small>${e.last_error}</small>`
        : e.attempts > 0
          ? html`Trying again soon (${e.attempts} tries)<br><small>${e.last_error}</small>`
          : 'Waiting to send'}</td>
    <td>${!e.sent_at && e.attempts > 0
      ? html`<form method="post" action="/admin/emails/${e.id}/retry">${csrfField(csrf)}<button class="link">Send again now</button></form>`
      : ''}</td>
  </tr>`,
  )}</tbody>
</table>`
  : html`<p class="muted">No emails yet. They go out when the order is paid.</p>`}`;
}

// ---- Products ----

function variantSummary(p: ProductFull, fmt: Formatter): Html {
  const active = p.variants.filter((v) => v.active);
  if (!active.length) return html`<strong class="error">No size for sale</strong>`;
  return html`${active.map(
    (v) => html`<span class="variant ${v.stock <= 0 ? 'out' : ''}">${v.size_grams ? html`${sizeLabel(v.size_grams)}: ` : ''}${fmt.money(v.price)}, stock ${v.stock}</span><br>`,
  )}`;
}

export function productsPage(products: ProductFull[], cats: Category[], fmt: Formatter, messages: string[]): Html {
  return html`<h1>Products</h1>
${notice(messages)}
<form method="get" action="/admin/products/new" class="inline">
  <label>Add a product in <select name="category">${cats.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select></label>
  <button class="primary">Add</button>
</form>
${products.length
  ? html`<table class="list products">
  <thead><tr><th></th><th>Product</th><th>Category</th><th>Price and stock</th><th>Store</th></tr></thead>
  <tbody>${products.map(
    (p) => html`<tr class="${p.hidden ? 'hidden-row' : ''}">
    <td class="thumb">${p.photo_id ? html`<img src="/photo/${p.photo_id}" alt="">` : html`<img class="placeholder" src="/static/placeholder.svg" alt="">`}</td>
    <td><a href="/admin/products/${p.id}"><strong>${p.name}</strong></a></td>
    <td>${p.category.name}</td>
    <td>${variantSummary(p, fmt)}</td>
    <td>${p.hidden ? html`<span class="badge cancelled">Hidden</span>` : html`<a href="/p/${p.slug}" target="_blank" rel="noopener">Visible</a>`}</td>
  </tr>`,
  )}</tbody>
</table>`
  : html`<p class="empty">No products yet. Add your first tea above.</p>`}`;
}

export interface VariantValues {
  sizeGrams: number;
  price: string;
  stock: string;
  stockBefore: string;
  active: boolean;
}

export interface ProductValues {
  name: string;
  categoryId: number;
  description: string;
  hidden: boolean;
  variants: VariantValues[];
}

export function productValues(p: ProductFull, fmt: Formatter): ProductValues {
  return {
    name: p.name,
    categoryId: p.category_id,
    description: p.description,
    hidden: !!p.hidden,
    variants: sizesFor(p.category).map((size) => {
      const v = p.variants.find((x) => x.size_grams === size);
      return {
        sizeGrams: size,
        price: v ? fmt.moneyInput(v.price) : '',
        stock: v ? String(v.stock) : '0',
        stockBefore: v ? String(v.stock) : '',
        active: v ? !!v.active : false,
      };
    }),
  };
}

export function emptyProductValues(category: Category): ProductValues {
  return {
    name: '',
    categoryId: category.id,
    description: '',
    hidden: false,
    variants: sizesFor(category).map((size) => ({ sizeGrams: size, price: '', stock: '0', stockBefore: '', active: true })),
  };
}

export function productFormPage(o: {
  product: ProductFull | null;
  values: ProductValues;
  categories: Category[];
  csrf: string;
  errors: Record<string, string>;
  messages: string[];
  fmt: Formatter;
}): Html {
  const { values, errors, product } = o;
  const category = o.categories.find((c) => c.id === values.categoryId)!;
  // A tea stays a tea: only offer categories of the same kind.
  const choices = o.categories.filter((c) => c.has_sizes === category.has_sizes);
  const action = product ? `/admin/products/${product.id}` : '/admin/products/new';
  const err = (key: string) => (errors[key] ? html`<small class="error">${errors[key]}</small>` : '');
  return html`<p class="crumbs"><a href="/admin/products">← Products</a></p>
<h1>${product ? product.name : `New product in ${category.name}`}</h1>
${notice(o.messages)}
${Object.keys(errors).length ? notice(['Please check the marked fields. Nothing was saved.'], 'error') : ''}
<div class="product-edit">
<form method="post" action="${action}" class="form">
  ${csrfField(o.csrf)}
  <label class="field ${errors.name ? 'has-error' : ''}"><span>Name</span>
    <input type="text" name="name" value="${values.name}" required maxlength="120">${err('name')}</label>
  <label class="field"><span>Category</span>
    <select name="category">${choices.map((c) => html`<option value="${c.id}" ${c.id === values.categoryId ? 'selected' : ''}>${c.name}</option>`)}</select></label>
  <label class="field"><span>Text <small class="muted">The first paragraph shows on the overview. Leave an empty line between paragraphs.</small></span>
    <textarea name="description" rows="8" maxlength="5000">${values.description}</textarea></label>

  <fieldset class="variants">
    <legend>${category.has_sizes ? 'Sizes, prices and stock' : 'Price and stock'}</legend>
    <table>
      <thead><tr>${category.has_sizes ? html`<th>Sell</th><th>Size</th>` : ''}<th>Price (${o.fmt.currencySymbol})</th><th>In stock</th></tr></thead>
      <tbody>${values.variants.map(
        (v) => html`<tr>
        ${category.has_sizes
          ? html`<td><input type="checkbox" name="active_${v.sizeGrams}" value="1" ${v.active ? 'checked' : ''} aria-label="Sell ${sizeLabel(v.sizeGrams)}"></td><td>${sizeLabel(v.sizeGrams)}</td>`
          : ''}
        <td class="${errors[`price_${v.sizeGrams}`] ? 'has-error' : ''}">${category.has_sizes ? '' : html`<input type="hidden" name="active_${v.sizeGrams}" value="1">`}<input type="text" inputmode="decimal" name="price_${v.sizeGrams}" value="${v.price}" size="8" placeholder="0.00">${err(`price_${v.sizeGrams}`)}</td>
        <td class="${errors[`stock_${v.sizeGrams}`] ? 'has-error' : ''}"><input type="number" name="stock_${v.sizeGrams}" value="${v.stock}" min="0" max="99999" step="1">
          <input type="hidden" name="before_${v.sizeGrams}" value="${v.stockBefore}">${err(`stock_${v.sizeGrams}`)}</td>
      </tr>`,
      )}</tbody>
    </table>
    <p class="muted small">Prices include VAT. Stock goes down by itself when a customer orders.</p>
  </fieldset>

  <label class="check"><input type="checkbox" name="hidden" value="1" ${values.hidden ? 'checked' : ''}>
    Hide from the store <small class="muted">(we stopped selling it; old orders stay)</small></label>

  <button class="primary">${product ? 'Save' : 'Add product'}</button>
</form>

${product
  ? html`<section class="photo-edit">
  <h2>Photo</h2>
  ${product.photo_id ? html`<img src="/photo/${product.photo_id}" alt="" class="preview">` : html`<p class="muted">No photo yet.</p>`}
  <label class="field"><span>${product.photo_id ? 'Replace the photo' : 'Add a photo'} <small class="muted">JPEG, PNG or WebP. We make it smaller before upload.</small></span>
    <input type="file" accept="image/jpeg,image/png,image/webp" data-photo-upload="/admin/products/${product.id}/photo" data-csrf="${o.csrf}"></label>
  <p class="photo-status muted" aria-live="polite"></p>
</section>`
  : html`<section class="photo-edit"><h2>Photo</h2><p class="muted">Add the photo after you save the product.</p></section>`}
</div>`;
}

// ---- Categories ----

export function categoriesPage(cats: (Category & { products: number })[], csrf: string, messages: string[], error?: string): Html {
  return html`<h1>Categories</h1>
${notice(messages)}
${error ? notice([error], 'error') : ''}
<p class="muted">The store shows the categories in this order (smaller number first). Teas come in 50 g, 100 g and 250 g. Other things have one size.</p>
<table class="list">
  <thead><tr><th>Name</th><th>Order</th><th>Kind</th><th>Products</th><th></th></tr></thead>
  <tbody>${cats.map(
    (c) => html`<tr>
    <td colspan="2"><form method="post" action="/admin/categories/${c.id}" class="inline" id="cat-${c.id}">
      ${csrfField(csrf)}
      <input type="text" name="name" value="${c.name}" required maxlength="60" aria-label="Name">
      <input type="number" name="sort" value="${c.sort}" step="1" aria-label="Order" class="short">
    </form></td>
    <td>${c.has_sizes ? 'Tea (3 sizes)' : 'One size'}</td>
    <td>${c.products}</td>
    <td><button form="cat-${c.id}">Save</button></td>
  </tr>`,
  )}</tbody>
</table>
<h2>Add a category</h2>
<form method="post" action="/admin/categories" class="inline">
  ${csrfField(csrf)}
  <input type="text" name="name" placeholder="White tea" required maxlength="60" aria-label="Name">
  <select name="kind" aria-label="Kind"><option value="sizes">Tea (3 sizes)</option><option value="one">One size</option></select>
  <button class="primary">Add</button>
</form>`;
}

// ---- Settings ----

export function settingsPage(o: {
  shippingFee: string;
  freeFrom: string;
  infoText: string;
  users: User[];
  backupDir: string;
  backupKeep: number;
  csrf: string;
  errors: Record<string, string>;
  messages: string[];
  fmt: Formatter;
  payments: string;
  smtp: boolean;
}): Html {
  const err = (key: string) => (o.errors[key] ? html`<small class="error">${o.errors[key]}</small>` : '');
  return html`<h1>Settings</h1>
${notice(o.messages)}
<form method="post" action="/admin/settings" class="form">
  ${csrfField(o.csrf)}
  <h2>Shipping</h2>
  <label class="field ${o.errors.shipping_fee ? 'has-error' : ''}"><span>Shipping price for one order</span>
    <input type="text" inputmode="decimal" name="shipping_fee" value="${o.shippingFee}" size="8">${err('shipping_fee')}</label>
  <label class="field ${o.errors.free_from ? 'has-error' : ''}"><span>Free shipping from <small class="muted">(empty: never free)</small></span>
    <input type="text" inputmode="decimal" name="free_from" value="${o.freeFrom}" size="8">${err('free_from')}</label>
  <h2>About page</h2>
  <label class="field"><span>Who you are, how to reach you, shipping times, returns. <small class="muted">Leave an empty line between paragraphs.</small></span>
    <textarea name="info_text" rows="12" maxlength="20000">${o.infoText}</textarea></label>
  <button class="primary">Save settings</button>
</form>

<h2>Backup</h2>
<p>The store makes a backup every day into <code>${o.backupDir}</code> and keeps the last ${o.backupKeep}.
Those copies are on the same computer as the store. Download a copy now and then, and keep it somewhere else.</p>
<p><a class="button" href="/admin/backup">Download all data now</a></p>

<h2>People who can log in</h2>
<ul>${o.users.map((u) => html`<li>${u.email}</li>`)}</ul>
<p class="muted">To add a person or change a password, run <code>npm run user add their@email.example</code> on the server.
To remove a person, run <code>npm run user remove their@email.example</code>.</p>

<h2>Status</h2>
<ul>
  <li>Payments: ${o.payments === 'stripe' ? 'Stripe' : html`<strong class="error">test mode, no real payments</strong>`}</li>
  <li>Emails: ${o.smtp ? 'sent through your mail server' : html`<strong class="error">not sent, only written to the log (SMTP_URL is empty)</strong>`}</li>
</ul>`;
}
