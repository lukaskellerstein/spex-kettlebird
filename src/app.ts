import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { esc, formatCzk, page, stockLabel } from "./html.ts";
import {
  addToBasket,
  getBasket,
  isSessionId,
  newSessionId,
  removeFromBasket,
  updateQuantity,
} from "./basket.ts";
import { config } from "./config.ts";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  checkCredentials,
  endSession,
  sessionUser,
  startSession,
} from "./auth.ts";
import { randomBytes } from "node:crypto";
import { getOrder, listOrders, placeOrder, shipOrder } from "./orders.ts";
import { defaultMail } from "./mail.ts";
import type { MailProvider } from "./mail.ts";
import { defaultPayments } from "./payment.ts";
import type { PaymentProvider } from "./payment.ts";
import { FORM_FIELDS, orderTotals, validateCheckout } from "./checkout.ts";
import type { CheckoutForm, FormErrors } from "./checkout.ts";
import {
  MAX_PHOTO_BYTES,
  addProduct,
  parsePriceHellers,
  priceFieldText,
  teaFieldNames,
  validateEditForm,
  validateTeaEditForm,
  validateProductForm,
} from "./admin-products.ts";
import type { EditForm, ProductErrors, ProductForm, TeaEditForm } from "./admin-products.ts";
import { parseMultipart } from "./multipart.ts";
import {
  KINDS,
  KIND_LABELS,
  SIZES,
  getProduct,
  getProductBySlug,
  getSizes,
  hasSizes,
  listAll,
  listVisibleByKind,
  setHidden,
  updateProduct,
  updateTea,
} from "./products.ts";
import type { Product, ProductSize } from "./products.ts";

export type App = {
  db: DatabaseSync;
  /** The payment interface. The code asks this, never a concrete provider. */
  payments?: PaymentProvider;
  /** The mail interface. The code asks this, never a concrete provider. */
  mail?: MailProvider;
  /** Key that signs the back-office session cookie. A random one per start when not given. */
  sessionSecret?: string;
  /** Where photos uploaded in the back office are kept. */
  uploadDir?: string;
};

type Ctx = {
  app: App;
  req: IncomingMessage;
  res: ServerResponse;
  params: string[];
};

type Handler = (ctx: Ctx) => void | Promise<void>;

const PHOTO_DIR = join(import.meta.dirname, "..", "public", "photos");
const PHOTO_TYPES: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
}

export function notFound(res: ServerResponse): void {
  sendHtml(res, 404, page("Not found", "<h1>Not found</h1><p><a href=\"/\">Back to the shop</a></p>"));
}

const health: Handler = ({ res }) => {
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end("ok");
};

/** The price and stock line of a catalog card. A tea shows its 100 g price, and is in stock when any size is. */
function catalogPriceStock(app: App, p: Product): string {
  if (!hasSizes(p.kind)) return `<div class="price">${formatCzk(p.priceHellers)}</div>\n<div>${stockLabel(p.stock)}</div>`;
  const sizes = getSizes(app.db, p.id);
  const main = sizes.find((s) => s.grams === 100);
  return `<div class="price">${main ? `100 g · ${formatCzk(main.priceHellers)}` : ""}</div>
<div>${stockLabel(sizes.reduce((n, s) => n + s.stock, 0))}</div>`;
}

const catalog: Handler = ({ app, res }) => {
  const groups = listVisibleByKind(app.db)
    .map(
      (g) => `<section>
<h2>${esc(KIND_LABELS[g.kind])}</h2>
<ul class="grid">
${g.products
  .map(
    (p) => `<li><a href="/products/${encodeURIComponent(p.slug)}">
<img src="/photos/${encodeURIComponent(p.photo)}" alt="${esc(p.name)}" width="200">
<div>${esc(p.name)}</div></a>
${catalogPriceStock(app, p)}</li>`,
  )
  .join("\n")}
</ul>
</section>`,
    )
    .join("\n");
  sendHtml(res, 200, page("Tea, teapots and cups", `<h1>Our tea</h1>\n${groups}`));
};

/** A teapot or a cup: one price, one stock. */
function plainBuyHtml(product: Product): string {
  return `<p class="price">${formatCzk(product.priceHellers)}</p>
<p>${stockLabel(product.stock)}</p>
${
  product.stock > 0
    ? `<form method="post" action="/basket/add">
<input type="hidden" name="product" value="${product.id}">
<label>Quantity <input type="number" name="quantity" value="1" min="1" max="${product.stock}"></label>
<button type="submit">Add to basket</button>
</form>`
    : ""
}`;
}

/** A tea: the choice of size, each with its price and stock. A sold-out size cannot be chosen. */
function sizeFormHtml(productId: number, sizes: ProductSize[]): string {
  const first = sizes.find((s) => s.stock > 0);
  const options = sizes
    .map(
      (s) => `<li><label><input type="radio" name="size" value="${s.grams}"${s.stock > 0 ? "" : " disabled"}${s === first ? " checked" : ""}>
${s.grams} g · <span class="price">${formatCzk(s.priceHellers)}</span> · ${stockLabel(s.stock)}</label></li>`,
    )
    .join("\n");
  return `<form method="post" action="/basket/add">
<input type="hidden" name="product" value="${productId}">
<fieldset><legend>Size</legend>
<ul>
${options}
</ul></fieldset>
${
  first
    ? `<label>Quantity <input type="number" name="quantity" value="1" min="1"></label>
<button type="submit">Add to basket</button>`
    : ""
}
</form>`;
}

const productPage: Handler = ({ app, res, params }) => {
  const product = getProductBySlug(app.db, params[0]!);
  if (!product || product.hidden) return notFound(res);
  const sizes = getSizes(app.db, product.id);
  const body = `<article>
<h1>${esc(product.name)}</h1>
<img src="/photos/${encodeURIComponent(product.photo)}" alt="${esc(product.name)}" width="400">
<p>${esc(product.text)}</p>
${sizes.length > 0 ? sizeFormHtml(product.id, sizes) : plainBuyHtml(product)}
</article>`;
  sendHtml(res, 200, page(product.name, body));
};

function sessionOf(req: IncomingMessage): string | undefined {
  const m = /(?:^|;\s*)kb_session=([0-9a-f]+)/.exec(req.headers.cookie ?? "");
  return isSessionId(m?.[1]) ? m![1] : undefined;
}

/** The basket session of this visitor; sets the cookie when there is none. */
function ensureSession(req: IncomingMessage, headers: Record<string, string>): string {
  const existing = sessionOf(req);
  if (existing) return existing;
  const id = newSessionId();
  headers["set-cookie"] = `kb_session=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`;
  return id;
}

async function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) break;
  }
  return new URLSearchParams(body);
}

function toInt(v: string | null): number {
  return /^-?\d{1,6}$/.test(v ?? "") ? Number(v) : NaN;
}

function redirect(res: ServerResponse, headers: Record<string, string>, to: string): void {
  res.writeHead(303, { ...headers, location: to });
  res.end();
}

const basketPage: Handler = ({ app, req, res }) => {
  const session = sessionOf(req);
  const { lines, totalHellers } = session ? getBasket(app.db, session) : { lines: [], totalHellers: 0 };
  if (lines.length === 0) {
    return sendHtml(
      res,
      200,
      page("Basket", `<h1>Your basket</h1><p>Your basket is empty.</p><p><a href="/">Back to the shop</a></p>`),
    );
  }
  const rows = lines
    .map(
      (l) => `<tr>
<td><a href="/products/${encodeURIComponent(l.slug)}">${esc(l.name)}</a>${l.grams ? ` <span class="size">${l.grams} g</span>` : ""}</td>
<td>${formatCzk(l.priceHellers)}</td>
<td><form method="post" action="/basket/update">
<input type="hidden" name="product" value="${l.productId}"><input type="hidden" name="size" value="${l.grams}">
<input type="number" name="quantity" value="${l.quantity}" min="0" max="${l.stock}" aria-label="Quantity of ${esc(l.name)}">
<button type="submit">Change</button></form></td>
<td>${formatCzk(l.priceHellers * l.quantity)}</td>
<td><form method="post" action="/basket/remove"><input type="hidden" name="product" value="${l.productId}"><input type="hidden" name="size" value="${l.grams}">
<button type="submit">Remove</button></form></td>
</tr>`,
    )
    .join("\n");
  const body = `<h1>Your basket</h1>
<table>
<thead><tr><th>Product</th><th>Price</th><th>Quantity</th><th>Line</th><th></th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<p class="price">Sum: ${formatCzk(totalHellers)}</p>
<p><a href="/">Keep shopping</a> · <a href="/checkout">Go to checkout</a></p>`;
  sendHtml(res, 200, page("Basket", body));
};

const basketAdd: Handler = async ({ app, req, res }) => {
  const form = await readForm(req);
  const id = toInt(form.get("product"));
  const qty = form.has("quantity") ? toInt(form.get("quantity")) : 1;
  const size = form.has("size") ? toInt(form.get("size")) : undefined;
  if (!Number.isInteger(id) || !Number.isInteger(qty)) return notFound(res);
  if (size !== undefined && !Number.isInteger(size)) return notFound(res);
  const headers: Record<string, string> = {};
  const session = ensureSession(req, headers);
  const result = addToBasket(app.db, session, id, qty, size);
  if (result === "not-found") return notFound(res);
  if (result === "sold-out") {
    res.writeHead(409, { ...headers, "content-type": "text/html; charset=utf-8" });
    return void res.end(
      page("Sold out", `<h1>Sold out</h1><p>Sorry, this product is sold out.</p><p><a href="/">Back to the shop</a></p>`),
    );
  }
  redirect(res, headers, "/basket");
};

const basketUpdate: Handler = async ({ app, req, res }) => {
  const form = await readForm(req);
  const id = toInt(form.get("product"));
  const qty = toInt(form.get("quantity"));
  const session = sessionOf(req);
  const size = form.has("size") ? toInt(form.get("size")) : undefined;
  if (session && Number.isInteger(id) && Number.isInteger(qty) && (size === undefined || Number.isInteger(size))) {
    updateQuantity(app.db, session, id, qty, size);
  }
  redirect(res, {}, "/basket");
};

const basketRemove: Handler = async ({ app, req, res }) => {
  const form = await readForm(req);
  const id = toInt(form.get("product"));
  const session = sessionOf(req);
  const size = form.has("size") ? toInt(form.get("size")) : undefined;
  if (session && Number.isInteger(id) && (size === undefined || Number.isInteger(size))) {
    removeFromBasket(app.db, session, id, size);
  }
  redirect(res, {}, "/basket");
};

/** The lines, shipping and total, shown to the customer before paying. */
function summaryHtml(lines: ReturnType<typeof getBasket>["lines"]): string {
  const t = orderTotals(lines);
  const rows = lines
    .map(
      (l) =>
        `<tr><td>${esc(l.name)}${l.grams ? ` (${l.grams} g)` : ""} × ${l.quantity}</td><td>${formatCzk(l.priceHellers * l.quantity)}</td></tr>`,
    )
    .join("\n");
  return `<table class="summary">
<tbody>
${rows}
<tr><td>Items</td><td>${formatCzk(t.itemsHellers)}</td></tr>
<tr><td>Shipping (${esc(config.country)})</td><td>${formatCzk(t.shippingHellers)}</td></tr>
<tr class="price"><td>Total</td><td>${formatCzk(t.totalHellers)}</td></tr>
</tbody>
</table>
<p>Prices include VAT. We ship only inside ${esc(config.country)}.</p>`;
}

const FIELD_LABELS: Record<(typeof FORM_FIELDS)[number], string> = {
  name: "Full name",
  street: "Street and number",
  city: "City",
  postcode: "Postcode",
  country: "Country",
  email: "Email",
};

function formHtml(values: CheckoutForm, errors: FormErrors): string {
  const fields = FORM_FIELDS.map((f) => {
    const err = errors[f];
    const type = f === "email" ? "email" : "text";
    return `<p><label>${FIELD_LABELS[f]}<br>
<input type="${type}" name="${f}" value="${esc(values[f])}"${err ? ` aria-invalid="true"` : ""}></label>
${err ? `<br><span class="error" role="alert">${esc(err)}</span>` : ""}</p>`;
  }).join("\n");
  return `<form method="post" action="/checkout" novalidate>
${fields}
<button type="submit">Continue</button>
</form>`;
}

function emptyForm(): CheckoutForm {
  return { name: "", street: "", city: "", postcode: "", country: config.country, email: "" };
}

const checkoutPage: Handler = ({ app, req, res }) => {
  const session = sessionOf(req);
  const { lines } = session ? getBasket(app.db, session) : { lines: [] };
  if (lines.length === 0) return redirect(res, {}, "/basket");
  const body = `<h1>Checkout</h1>\n${summaryHtml(lines)}\n${formHtml(emptyForm(), {})}`;
  sendHtml(res, 200, page("Checkout", body));
};

const checkoutSubmit: Handler = async ({ app, req, res }) => {
  const session = sessionOf(req);
  const { lines } = session ? getBasket(app.db, session) : { lines: [] };
  if (lines.length === 0) return redirect(res, {}, "/basket");
  const data = await readForm(req);
  const values = emptyForm();
  for (const f of FORM_FIELDS) values[f] = (data.get(f) ?? "").trim().slice(0, 200);
  const errors = validateCheckout(values);
  if (Object.keys(errors).length > 0) {
    const body = `<h1>Checkout</h1>\n<p class="error" role="alert">Please fix the marked fields.</p>\n${summaryHtml(lines)}\n${formHtml(values, errors)}`;
    return sendHtml(res, 422, page("Checkout", body));
  }
  const result = await placeOrder(app.db, app.payments!, session!, values, data.get("payment_token") ?? undefined, app.mail);
  if (result.ok) return redirect(res, {}, `/order/${result.orderId}/done`);
  if (result.reason === "empty") return redirect(res, {}, "/basket");
  const status = result.reason === "payment" ? 402 : 409;
  const fresh = getBasket(app.db, session!).lines;
  const body = `<h1>Checkout</h1>\n<p class="error" role="alert">${esc(result.message)} Your basket is kept.</p>\n${summaryHtml(fresh)}\n${formHtml(values, {})}`;
  sendHtml(res, status, page("Checkout", body));
};

/** Only a saved, paid order has a page. An order exists only after a good payment, so it has a payment id. */
const orderDone: Handler = ({ app, res, params }) => {
  const id = /^\d{1,9}$/.test(params[0]!) ? Number(params[0]) : NaN;
  const order = Number.isInteger(id)
    ? (app.db.prepare("SELECT id FROM orders WHERE id = ? AND payment_id != ''").get(id) as { id: number } | undefined)
    : undefined;
  if (!order) return notFound(res);
  sendHtml(
    res,
    200,
    page(
      "Thank you",
      `<h1>Thank you for your order!</h1>
<p>Your order number is <strong class="order-number">${order.id}</strong>.</p>
<p><a href="/">Back to the shop</a></p>`,
    ),
  );
};

function adminCookie(req: IncomingMessage): string | undefined {
  return /(?:^|;\s*)kb_admin=([0-9a-f.]+)/.exec(req.headers.cookie ?? "")?.[1];
}

function loginHtml(failed: boolean): string {
  return `<h1>Back office sign-in</h1>
${failed ? `<p class="error" role="alert">Wrong email or password.</p>` : ""}
<form method="post" action="/admin/login">
<p><label>Email<br><input type="email" name="email" autocomplete="username"></label></p>
<p><label>Password<br><input type="password" name="password" autocomplete="current-password"></label></p>
<button type="submit">Sign in</button>
</form>`;
}

const loginPage: Handler = ({ res }) => sendHtml(res, 200, page("Sign in", loginHtml(false)));

const loginSubmit: Handler = async ({ app, req, res }) => {
  const form = await readForm(req);
  const userId = checkCredentials(app.db, form.get("email") ?? "", form.get("password") ?? "");
  if (userId === undefined) return sendHtml(res, 401, page("Sign in", loginHtml(true)));
  const value = startSession(app.db, userId, app.sessionSecret!);
  redirect(
    res,
    { "set-cookie": `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}` },
    "/admin",
  );
};

const logout: Handler = ({ app, req, res }) => {
  endSession(app.db, adminCookie(req), app.sessionSecret!);
  redirect(res, { "set-cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` }, "/admin/login");
};

/** Price and stock for the back-office list: one value, or one for each size of a tea. */
function sizeCells(app: App, p: Product): { price: string; stock: string } {
  if (!hasSizes(p.kind)) return { price: formatCzk(p.priceHellers), stock: String(p.stock) };
  const sizes = getSizes(app.db, p.id);
  return {
    price: sizes.map((s) => `${s.grams} g: ${formatCzk(s.priceHellers)}`).join("<br>"),
    stock: sizes.map((s) => `${s.grams} g: ${s.stock}`).join("<br>"),
  };
}

const adminHome: Handler = ({ app, res }) => {
  const rows = listAll(app.db)
    .map(
      (p) => `<tr>
<td>${esc(p.name)}${p.hidden ? ` <em class="hidden-mark">(hidden)</em>` : ""}</td>
<td>${esc(KIND_LABELS[p.kind])}</td>
<td>${sizeCells(app, p).price}</td>
<td>${sizeCells(app, p).stock}</td>
<td><a href="/admin/products/${p.id}/edit">Edit</a>
<form method="post" action="/admin/products/${p.id}/${p.hidden ? "show" : "hide"}" style="display:inline"><button type="submit">${p.hidden ? "Show" : "Hide"}</button></form></td>
</tr>`,
    )
    .join("\n");
  sendHtml(
    res,
    200,
    page(
      "Back office",
      `<h1>Back office</h1>
<p><a href="/admin/products/new">Add a product</a> · <a href="/admin/orders">Orders</a></p>
<table>
<thead><tr><th>Product</th><th>Kind</th><th>Price</th><th>Stock</th><th></th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<form method="post" action="/admin/logout"><button type="submit">Sign out</button></form>`,
    ),
  );
};

function editFormHtml(p: Product, v: EditForm, errors: Partial<Record<keyof EditForm, string>>): string {
  const err = (k: keyof EditForm) =>
    errors[k] ? `<br><span class="error" role="alert">${esc(errors[k]!)}</span>` : "";
  return `<form method="post" action="/admin/products/${p.id}">
<p><label>Text<br><textarea name="text" rows="4" cols="50">${esc(v.text)}</textarea></label>${err("text")}</p>
<p><label>Price in CZK<br><input type="text" name="price" value="${esc(v.price)}"></label>${err("price")}</p>
<p><label>Stock<br><input type="text" name="stock" value="${esc(v.stock)}"></label>${err("stock")}</p>
<button type="submit">Save</button>
</form>`;
}

const adminOrders: Handler = ({ app, req, res }) => {
  const q = new URL(req.url ?? "/", "http://localhost").searchParams.get("status");
  const filter = q === "new" || q === "shipped" ? q : undefined;
  const filters = [
    { label: "All", href: "/admin/orders", on: filter === undefined },
    { label: "New", href: "/admin/orders?status=new", on: filter === "new" },
    { label: "Shipped", href: "/admin/orders?status=shipped", on: filter === "shipped" },
  ]
    .map((f) => (f.on ? `<strong>${f.label}</strong>` : `<a href="${f.href}">${f.label}</a>`))
    .join(" · ");
  const rows = listOrders(app.db, filter)
    .map(
      (o) => `<tr>
<td><a href="/admin/orders/${o.id}">#${o.id}</a></td>
<td>${esc(o.createdAt.slice(0, 10))}</td>
<td>${esc(o.name)}</td>
<td>${formatCzk(o.totalHellers)}</td>
<td>${esc(o.status)}</td>
</tr>`,
    )
    .join("\n");
  sendHtml(
    res,
    200,
    page(
      "Orders",
      `<h1>Orders</h1>
<p>${filters}</p>
<table>
<thead><tr><th>Number</th><th>Date</th><th>Name</th><th>Total</th><th>Status</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<p><a href="/admin">Back</a></p>`,
    ),
  );
};

const adminOrderPage: Handler = ({ app, res, params }) => {
  const id = /^\d{1,9}$/.test(params[0]!) ? Number(params[0]) : NaN;
  const order = Number.isInteger(id) ? getOrder(app.db, id) : undefined;
  if (!order) return notFound(res);
  const lines = order.lines
    .map(
      (l) => `<tr>
<td>${esc(l.name)}${l.grams ? ` (${l.grams} g)` : ""}</td>
<td>${l.quantity}</td>
<td>${formatCzk(l.priceHellers)}</td>
<td>${formatCzk(l.priceHellers * l.quantity)}</td>
</tr>`,
    )
    .join("\n");
  sendHtml(
    res,
    200,
    page(
      `Order #${order.id}`,
      `<h1>Order #${order.id}</h1>
<p>Date: ${esc(order.createdAt.slice(0, 10))} · Status: ${esc(order.status)}${order.shippedAt ? ` on ${esc(order.shippedAt.slice(0, 10))}` : ""}</p>
${
  order.status === "new"
    ? `<form method="post" action="/admin/orders/${order.id}/ship"><button type="submit">Mark as shipped</button></form>`
    : ""
}
<h2>Lines</h2>
<table>
<thead><tr><th>Product</th><th>Quantity</th><th>Price</th><th>Sum</th></tr></thead>
<tbody>
${lines}
</tbody>
</table>
<p>Items: ${formatCzk(order.itemsHellers)}<br>Shipping: ${formatCzk(order.shippingHellers)}<br>
<strong>Total: ${formatCzk(order.totalHellers)}</strong></p>
<h2>Address</h2>
<p>${esc(order.name)}<br>${esc(order.street)}<br>${esc(order.postcode)} ${esc(order.city)}<br>${esc(order.country)}</p>
<p>Email: ${esc(order.email)}</p>
<p><a href="/admin/orders">Back to the orders</a></p>`,
    ),
  );
};

const adminShipOrder: Handler = ({ app, res, params }) => {
  const id = /^\d{1,9}$/.test(params[0]!) ? Number(params[0]) : NaN;
  if (!Number.isInteger(id) || !shipOrder(app.db, id)) return notFound(res);
  redirect(res, {}, `/admin/orders/${id}`);
};

function adminProduct(app: App, idText: string): Product | undefined {
  return /^\d{1,9}$/.test(idText) ? getProduct(app.db, Number(idText)) : undefined;
}

/** The edit form of a tea: the text and a price and stock for each size. */
function teaEditFormHtml(p: Product, v: Record<string, string>, errors: Record<string, string>): string {
  const err = (k: string) => (errors[k] ? `<br><span class="error" role="alert">${esc(errors[k]!)}</span>` : "");
  const rows = SIZES.map((grams) => {
    const n = teaFieldNames(grams);
    return `<tr><td>${grams} g</td>
<td><label>Price in CZK<br><input type="text" name="${n.price}" value="${esc(v[n.price] ?? "")}"></label>${err(n.price)}</td>
<td><label>Stock<br><input type="text" name="${n.stock}" value="${esc(v[n.stock] ?? "")}"></label>${err(n.stock)}</td></tr>`;
  }).join("\n");
  return `<form method="post" action="/admin/products/${p.id}">
<p><label>Text<br><textarea name="text" rows="4" cols="50">${esc(v.text ?? "")}</textarea></label>${err("text")}</p>
<table>
<thead><tr><th>Size</th><th>Price</th><th>Stock</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<button type="submit">Save</button>
</form>`;
}

function teaFormValues(app: App, p: Product): Record<string, string> {
  const v: Record<string, string> = { text: p.text };
  for (const s of getSizes(app.db, p.id)) {
    const n = teaFieldNames(s.grams);
    v[n.price] = priceFieldText(s.priceHellers);
    v[n.stock] = String(s.stock);
  }
  return v;
}

const editProductPage: Handler = ({ app, res, params }) => {
  const p = adminProduct(app, params[0]!);
  if (!p) return notFound(res);
  const form = hasSizes(p.kind)
    ? teaEditFormHtml(p, teaFormValues(app, p), {})
    : editFormHtml(p, { text: p.text, price: priceFieldText(p.priceHellers), stock: String(p.stock) }, {});
  sendHtml(res, 200, page(`Edit ${p.name}`, `<h1>Edit ${esc(p.name)}</h1>\n${form}\n<p><a href="/admin">Back</a></p>`));
};

const hideShow: Handler = ({ app, res, params }) => {
  const p = adminProduct(app, params[0]!);
  if (!p) return notFound(res);
  setHidden(app.db, p.id, params[1] === "hide");
  redirect(res, {}, "/admin");
};

const saveProduct: Handler = async ({ app, req, res, params }) => {
  const p = adminProduct(app, params[0]!);
  if (!p) return notFound(res);
  const data = await readForm(req);
  if (hasSizes(p.kind)) {
    const tv: Record<string, string> = { text: (data.get("text") ?? "").trim().slice(0, 2000) };
    for (const grams of SIZES) {
      const n = teaFieldNames(grams);
      tv[n.price] = (data.get(n.price) ?? "").trim();
      tv[n.stock] = (data.get(n.stock) ?? "").trim();
    }
    const teaErrors = validateTeaEditForm(tv as TeaEditForm);
    if (Object.keys(teaErrors).length > 0) {
      return sendHtml(
        res,
        422,
        page(
          `Edit ${p.name}`,
          `<h1>Edit ${esc(p.name)}</h1>\n<p class="error" role="alert">Please fix the marked fields.</p>\n${teaEditFormHtml(p, tv, teaErrors)}`,
        ),
      );
    }
    updateTea(app.db, p.id, {
      text: tv.text!,
      sizes: SIZES.map((grams) => {
        const n = teaFieldNames(grams);
        return { grams, priceHellers: parsePriceHellers(tv[n.price]!), stock: Number(tv[n.stock]) };
      }),
    });
    return redirect(res, {}, "/admin");
  }
  const v: EditForm = {
    text: (data.get("text") ?? "").trim().slice(0, 2000),
    price: (data.get("price") ?? "").trim(),
    stock: (data.get("stock") ?? "").trim(),
  };
  const errors = validateEditForm(v);
  if (Object.keys(errors).length > 0) {
    return sendHtml(
      res,
      422,
      page(
        `Edit ${p.name}`,
        `<h1>Edit ${esc(p.name)}</h1>\n<p class="error" role="alert">Please fix the marked fields.</p>\n${editFormHtml(p, v, errors)}`,
      ),
    );
  }
  updateProduct(app.db, p.id, { text: v.text, priceHellers: parsePriceHellers(v.price), stock: Number(v.stock) });
  redirect(res, {}, "/admin");
};

const photo: Handler = async ({ app, res, params }) => {
  const name = params[0]!;
  const type = PHOTO_TYPES[extname(name).toLowerCase()];
  if (!type || !/^[\w.-]+$/.test(name) || name.startsWith(".")) return notFound(res);
  for (const dir of [PHOTO_DIR, app.uploadDir!]) {
    try {
      const data = await readFile(join(dir, name));
      res.writeHead(200, { "content-type": type, "cache-control": "public, max-age=300" });
      return void res.end(data);
    } catch {
      // try the next folder
    }
  }
  notFound(res);
};

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const PRODUCT_LABELS: Record<keyof ProductForm, string> = {
  name: "Name",
  kind: "Kind",
  text: "Text",
  price: "Price in CZK",
  stock: "Stock",
};

function productFormHtml(v: ProductForm, errors: ProductErrors): string {
  const err = (k: keyof ProductErrors) =>
    errors[k] ? `<br><span class="error" role="alert">${esc(errors[k]!)}</span>` : "";
  const kinds = KINDS.map(
    (k) => `<option value="${k}"${v.kind === k ? " selected" : ""}>${esc(KIND_LABELS[k])}</option>`,
  ).join("");
  return `<form method="post" action="/admin/products" enctype="multipart/form-data" novalidate>
<p><label>${PRODUCT_LABELS.name}<br><input type="text" name="name" value="${esc(v.name)}"></label>${err("name")}</p>
<p><label>${PRODUCT_LABELS.kind}<br><select name="kind"><option value="">Choose…</option>${kinds}</select></label>${err("kind")}</p>
<p><label>${PRODUCT_LABELS.text}<br><textarea name="text" rows="4" cols="50">${esc(v.text)}</textarea></label>${err("text")}</p>
<p><label>${PRODUCT_LABELS.price}<br><input type="text" name="price" value="${esc(v.price)}"></label>${err("price")}</p>
<p><label>${PRODUCT_LABELS.stock}<br><input type="text" name="stock" value="${esc(v.stock)}"></label>${err("stock")}</p>
<p><label>Photo (PNG, JPEG or WebP, up to 2 MB)<br><input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label>${err("photo")}</p>
<button type="submit">Add product</button>
</form>`;
}

const emptyProductForm: ProductForm = { name: "", kind: "", text: "", price: "", stock: "" };

const newProductPage: Handler = ({ res }) =>
  sendHtml(
    res,
    200,
    page("Add a product", `<h1>Add a product</h1>\n${productFormHtml(emptyProductForm, {})}\n<p><a href="/admin">Back</a></p>`),
  );

const createProduct: Handler = async ({ app, req, res }) => {
  const body = await readBody(req, MAX_PHOTO_BYTES + 100_000);
  const parts = body ? parseMultipart(body, req.headers["content-type"]) : [];
  const text = (n: string) => (parts.find((p) => p.name === n && p.filename === undefined)?.data.toString("utf8") ?? "").trim().slice(0, 2000);
  const values: ProductForm = {
    name: text("name").slice(0, 200),
    kind: text("kind"),
    text: text("text"),
    price: text("price"),
    stock: text("stock"),
  };
  const file = parts.find((p) => p.name === "photo" && p.filename !== undefined)?.data;
  const errors = body ? validateProductForm(values, file) : { photo: "The photo is too big. The limit is 2 MB." };
  if (Object.keys(errors).length > 0) {
    return sendHtml(
      res,
      422,
      page(
        "Add a product",
        `<h1>Add a product</h1>\n<p class="error" role="alert">Please fix the marked fields.</p>\n${productFormHtml(values, errors)}`,
      ),
    );
  }
  await addProduct(app.db, app.uploadDir!, values, file!);
  redirect(res, {}, "/admin");
};

const routes: { method: string; pattern: RegExp; handler: Handler }[] = [
  { method: "GET", pattern: /^\/$/, handler: catalog },
  { method: "GET", pattern: /^\/health$/, handler: health },
  { method: "GET", pattern: /^\/products\/([^/]+)$/, handler: productPage },
  { method: "GET", pattern: /^\/basket$/, handler: basketPage },
  { method: "GET", pattern: /^\/checkout$/, handler: checkoutPage },
  { method: "GET", pattern: /^\/order\/([^/]+)\/done$/, handler: orderDone },
  { method: "POST", pattern: /^\/checkout$/, handler: checkoutSubmit },
  { method: "POST", pattern: /^\/basket\/add$/, handler: basketAdd },
  { method: "POST", pattern: /^\/basket\/update$/, handler: basketUpdate },
  { method: "POST", pattern: /^\/basket\/remove$/, handler: basketRemove },
  { method: "GET", pattern: /^\/admin\/login$/, handler: loginPage },
  { method: "POST", pattern: /^\/admin\/login$/, handler: loginSubmit },
  { method: "POST", pattern: /^\/admin\/logout$/, handler: logout },
  { method: "GET", pattern: /^\/admin\/?$/, handler: adminHome },
  { method: "GET", pattern: /^\/admin\/orders\/?$/, handler: adminOrders },
  { method: "GET", pattern: /^\/admin\/orders\/([^/]+)$/, handler: adminOrderPage },
  { method: "POST", pattern: /^\/admin\/orders\/([^/]+)\/ship$/, handler: adminShipOrder },
  { method: "GET", pattern: /^\/admin\/products\/new$/, handler: newProductPage },
  { method: "POST", pattern: /^\/admin\/products$/, handler: createProduct },
  { method: "GET", pattern: /^\/admin\/products\/([^/]+)\/edit$/, handler: editProductPage },
  { method: "POST", pattern: /^\/admin\/products\/([^/]+)$/, handler: saveProduct },
  { method: "POST", pattern: /^\/admin\/products\/([^/]+)\/(hide|show)$/, handler: hideShow },
  { method: "GET", pattern: /^\/photos\/([^/]+)$/, handler: photo },
];

export function createApp(given: App): Server {
  const app: App = {
    ...given,
    payments: given.payments ?? defaultPayments(),
    mail: given.mail ?? defaultMail(config.mailFolder),
    uploadDir: given.uploadDir ?? process.env.KETTLEBIRD_UPLOADS ?? "data/uploads",
    sessionSecret: given.sessionSecret ?? process.env.KETTLEBIRD_SESSION_SECRET ?? randomBytes(32).toString("hex"),
  };
  return createServer(async (req, res) => {
    try {
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      // Every back-office URL needs a session, except the sign-in page itself.
      if (/^\/admin(\/|$)/.test(path) && path !== "/admin/login") {
        if (sessionUser(app.db, adminCookie(req), app.sessionSecret!) === undefined) {
          return redirect(res, {}, "/admin/login");
        }
      }
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.pattern.exec(path);
        if (!m) continue;
        const params = m.slice(1).map((p) => decodeURIComponent(p));
        await r.handler({ app, req, res, params });
        return;
      }
      notFound(res);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      }
      res.end("Something went wrong");
    }
  });
}
