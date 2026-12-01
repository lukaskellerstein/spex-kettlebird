import { esc, layout } from './html.ts';
import {
  EMPTY_PRODUCT,
  MAX_NAME,
  MAX_TEXT,
  UPLOAD_TYPES,
  type ProductErrors,
  type ProductInput,
} from './product-form.ts';
import { KINDS, type AdminProduct } from './products.ts';
import type { Session } from './sessions.ts';
import { t } from './texts.ts';

/** The hidden field with the CSRF token. Every back office form that changes data has it (spec 003, A4). */
export function csrfField(token: string): string {
  return `<input type="hidden" name="csrf" value="${esc(token)}">`;
}

/** A back office page: the header has the sign-out button. */
export function adminPage(title: string, body: string, session: Session): string {
  const a = t.admin;
  const links = `<a href="/admin">${esc(a.products)}</a> <a href="/admin/orders">${esc(a.orders)}</a> <a href="/admin/settings">${esc(a.settings)}</a> <a href="/admin/backup">${esc(a.backup)}</a>`;
  const header = `<header><div><a href="/admin"><h1>${esc(t.storeName)}</h1></a><p>${esc(a.title)}</p></div><nav>${links} <span>${esc(a.signedInAs(session.email))}</span><form method="post" action="/admin/sign-out">${csrfField(session.csrf)}<button>${esc(a.signOut)}</button></form></nav></header>`;
  return layout(`${title} · ${a.title}`, body, header);
}

function bareHeader(): string {
  return `<header><div><h1>${esc(t.storeName)}</h1><p>${esc(t.admin.title)}</p></div></header>`;
}

/** The sign-in page: email and password. There is no sign-up (spec 003, A2). */
export function signInPage(token: string, email = '', message?: string): string {
  const a = t.admin;
  const notice = message ? `<p class="notice">${esc(message)}</p>` : '';
  return layout(
    a.signInTitle,
    `<h2>${esc(a.signInTitle)}</h2>${notice}
<form class="admin" method="post" action="/admin/sign-in">${csrfField(token)}
<div class="field"><label for="email">${esc(a.email)}</label><input type="email" id="email" name="email" value="${esc(email)}" autocomplete="username" required></div>
<div class="field"><label for="password">${esc(a.password)}</label><input type="password" id="password" name="password" autocomplete="current-password" required></div>
<button>${esc(a.signIn)}</button>
</form>`,
    bareHeader(),
  );
}

/** A form with no CSRF token or a wrong one: nothing changed. */
export function formExpiredPage(): string {
  const a = t.admin;
  return layout(a.formExpiredTitle, `<h2>${esc(a.formExpiredTitle)}</h2><p>${esc(a.formExpiredText)}</p>`, bareHeader());
}

export function adminNotFoundPage(session: Session): string {
  return adminPage(t.notFoundTitle, `<h2>${esc(t.notFoundTitle)}</h2><p>${esc(t.notFoundText)}</p>`, session);
}

/** The button that hides a product, or shows a hidden one again. */
function hideButton(p: AdminProduct, session: Session): string {
  const action = p.hidden ? 'show' : 'hide';
  return `<form method="post" action="/admin/products/${p.id}/${action}">${csrfField(session.csrf)}<button>${esc(p.hidden ? t.admin.show : t.admin.hide)}</button></form>`;
}

/** The list of every product, the hidden ones too (spec 003, A5). */
export function productListPage(products: AdminProduct[], session: Session): string {
  const a = t.admin;
  const rows = products
    .map(
      (p) => `<tr class="product"><td><a href="/admin/products/${p.id}">${esc(p.name)}</a></td><td>${esc(t.kinds[p.kind])}</td><td class="money">${esc(t.price(p.price))}</td><td>${p.stock}</td><td>${esc(p.hidden ? a.hidden : a.shown)}</td><td class="actions">${hideButton(p, session)}</td></tr>`,
    )
    .join('\n');
  const table = products.length
    ? `<table class="basket"><thead><tr><th>${esc(a.name)}</th><th>${esc(a.kind)}</th><th class="money">${esc(a.price)}</th><th>${esc(a.stock)}</th><th>${esc(a.state)}</th><th></th></tr></thead>
<tbody>
${rows}
</tbody></table>`
    : `<p>${esc(a.noProducts)}</p>`;
  return adminPage(
    a.products,
    `<h2>${esc(a.products)}</h2>\n<p><a class="button" href="/admin/products/new">${esc(a.addProduct)}</a></p>\n${table}`,
    session,
  );
}

/** The values of a product, as the form shows them. */
export function productInput(p: AdminProduct): ProductInput {
  return { name: p.name, kind: p.kind, description: p.description, price: String(p.price), stock: String(p.stock) };
}

/** The photo the product has now, if any. A hidden product's photo is not public, so only a note shows. */
function currentPhoto(p: AdminProduct | undefined): string {
  if (!p?.hasPhoto) return '';
  const a = t.admin;
  const now = p.hidden
    ? esc(a.photoHidden)
    : `${esc(a.photoNow)}<br><img src="/photos/${p.id}?v=${p.photoVersion}" alt="${esc(p.name)}" width="160" height="120">`;
  return `<p>${now}<br>${esc(a.photoKeep)}</p>`;
}

/** The answer to a form body over the upload limit: nothing is saved. */
export function uploadTooLargePage(session: Session): string {
  const a = t.admin;
  return adminPage(
    a.errors.photoTooLarge,
    `<h2>${esc(a.errors.photoTooLarge)}</h2><p>${esc(a.nothingSaved)}</p><p><a href="/admin">${esc(a.back)}</a></p>`,
    session,
  );
}

/**
 * The form to add a product (`id` undefined) or to change one. A field with a problem shows
 * its message, and the form keeps what the owner typed.
 */
export function productFormPage(
  session: Session,
  id?: number,
  input = EMPTY_PRODUCT,
  errors: ProductErrors = {},
  product?: AdminProduct,
): string {
  const a = t.admin;
  const title = id === undefined ? a.addProduct : a.editProduct;
  const error = (name: keyof ProductErrors) => (errors[name] ? `<p class="error">${esc(errors[name])}</p>` : '');
  const text = (name: 'name' | 'price' | 'stock', label: string, attrs: string) =>
    `<div class="field"><label for="${name}">${esc(label)}</label><input ${attrs} id="${name}" name="${name}" value="${esc(input[name])}" required>${error(name)}</div>`;
  const options = KINDS.map(
    (kind) => `<option value="${kind}"${kind === input.kind ? ' selected' : ''}>${esc(t.kinds[kind])}</option>`,
  ).join('');
  const notice = Object.keys(errors).length > 0 ? `<p class="notice">${esc(t.checkoutFormHasErrors)}</p>` : '';
  return adminPage(
    title,
    `<h2>${esc(title)}</h2>${notice}
<form class="admin" method="post" action="/admin/products${id === undefined ? '' : `/${id}`}" enctype="multipart/form-data">${csrfField(session.csrf)}
${text('name', a.name, `type="text" maxlength="${MAX_NAME}"`)}
<div class="field"><label for="kind">${esc(a.kind)}</label><select id="kind" name="kind">${options}</select>${error('kind')}</div>
<div class="field"><label for="description">${esc(a.description)}</label><textarea id="description" name="description" rows="4" maxlength="${MAX_TEXT}">${esc(input.description)}</textarea>${error('description')}</div>
${text('price', a.priceLabel, 'type="number" min="0" step="1" inputmode="numeric"')}
${text('stock', a.stockLabel, 'type="number" min="0" step="1" inputmode="numeric"')}
<div class="field"><label for="photo">${esc(a.photo)}</label>${currentPhoto(product)}<input type="file" id="photo" name="photo" accept="${UPLOAD_TYPES.join(',')}">${error('photo')}</div>
<button>${esc(a.save)}</button> <a href="/admin">${esc(a.back)}</a>
</form>`,
    session,
  );
}
