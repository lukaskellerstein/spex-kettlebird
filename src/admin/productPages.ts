import type { AppRouter } from "../app.ts";
import {
  KINDS,
  SIZES,
  createProduct,
  getProduct,
  isKind,
  isSizedKind,
  kindName,
  listAllProducts,
  setHidden,
  sizeLabel,
  updateProduct,
  variantProblem,
  type ImageInput,
  type KindId,
  type Product,
  type ProductInput,
  type VariantInput,
} from "../catalog.ts";
import { html, type SafeHtml } from "../lib/html.ts";
import { formFile, formString, HttpError, htmlResponse, redirect } from "../lib/http.ts";
import { centsToInput, parseMoney } from "../lib/money.ts";
import { adminPage, csrfField, money } from "../views/layout.ts";
import { guarded, type AdminCtx } from "./guard.ts";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_STOCK = 100_000;

/** What the form shows. Strings, so we can show back exactly what was typed. */
type FormValues = {
  name: string;
  kind: KindId;
  description: string;
  hidden: boolean;
  /** key: grams as text, or "none" for teapots and cups */
  prices: Record<string, string>;
  stocks: Record<string, string>;
  /**
   * The stock when the form was first opened, in hidden fields. It stays the same
   * when the form comes back with errors. The save uses it to apply only the
   * owner's change, so orders placed while the form is open are not lost.
   */
  stocksShown: Record<string, string>;
};

const SIZE_KEYS = SIZES.map(String);

function valuesFrom(p: Product): FormValues {
  const prices: Record<string, string> = {};
  const stocks: Record<string, string> = {};
  for (const v of p.variants) {
    const key = v.sizeGrams === null ? "none" : String(v.sizeGrams);
    prices[key] = centsToInput(v.priceCents);
    stocks[key] = String(v.stock);
  }
  return { name: p.name, kind: p.kind, description: p.description, hidden: p.hidden, prices, stocks, stocksShown: { ...stocks } };
}

const EMPTY: FormValues = { name: "", kind: "green", description: "", hidden: false, prices: {}, stocks: {}, stocksShown: {} };

/** Check the image by its first bytes. The file name and the browser's type can lie. */
export function detectImageType(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return "image/png";
  }
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") {
    return "image/webp";
  }
  return null;
}

type Parsed = { input: ProductInput | null; values: FormValues; errors: string[]; image: ImageInput | null };

async function parseForm(form: FormData): Promise<Parsed> {
  const errors: string[] = [];
  const kindText = formString(form, "kind");
  const kind: KindId = isKind(kindText) ? kindText : "green";
  if (!isKind(kindText)) errors.push("Choose a kind.");
  const values: FormValues = {
    name: formString(form, "name"),
    kind,
    description: formString(form, "description"),
    hidden: form.get("hidden") === "1",
    prices: {},
    stocks: {},
    stocksShown: {},
  };
  for (const key of [...SIZE_KEYS, "none"]) {
    values.prices[key] = formString(form, `price_${key}`);
    values.stocks[key] = formString(form, `stock_${key}`);
    values.stocksShown[key] = formString(form, `stock_shown_${key}`);
  }
  if (!values.name) errors.push("Give the product a name.");
  if (values.name.length > 100) errors.push("Keep the name under 100 characters.");
  if (values.description.length > 5000) errors.push("Keep the text under 5000 characters.");

  const variants: VariantInput[] = [];
  const errorsBefore = errors.length;
  const keys = isSizedKind(kind) ? SIZE_KEYS : ["none"];
  for (const key of keys) {
    const label = key === "none" ? "" : `${key} g: `;
    const priceText = values.prices[key] ?? "";
    const stockText = values.stocks[key] ?? "";
    // For teas, an empty price means "we do not sell this size".
    if (key !== "none" && priceText === "") continue;
    const price = parseMoney(priceText);
    if (price === null || price <= 0) {
      errors.push(`${label}The price must be a number like 8.50.`);
      continue;
    }
    const stock = stockText === "" ? 0 : /^\d{1,6}$/.test(stockText) ? Number(stockText) : -1;
    if (stock < 0 || stock > MAX_STOCK) {
      errors.push(`${label}The stock must be a whole number, 0 or more.`);
      continue;
    }
    const shownText = values.stocksShown[key] ?? "";
    const stockShown = /^\d{1,6}$/.test(shownText) ? Number(shownText) : null;
    variants.push({ sizeGrams: key === "none" ? null : Number(key), priceCents: price, stock, stockShown });
  }
  if (errors.length === errorsBefore) {
    // Prices and stock were fine one by one. Now check them together.
    const problem = variantProblem(kind, variants);
    if (problem) errors.push(problem);
  }

  let image: ImageInput | null = null;
  const file = formFile(form, "photo");
  if (file) {
    if (file.size > MAX_IMAGE_BYTES) {
      errors.push("The photo is larger than 5 MB. Please make it smaller.");
    } else {
      const data = new Uint8Array(await file.arrayBuffer());
      const type = detectImageType(data);
      if (!type) errors.push("The photo must be a JPEG, PNG or WebP image.");
      else image = { contentType: type, data };
    }
  }
  const input = errors.length === 0 ? { ...values, variants } : null;
  return { input, values, errors, image };
}

function variantFields(v: FormValues): SafeHtml {
  // Both sets are in the page. admin.js shows only the one that fits the kind.
  return html`<fieldset class="variants" data-for="sized">
  <legend>Sizes, prices and stock <span class="hint">(teas)</span></legend>
  <p class="hint">Leave the price empty for a size you do not sell.</p>
  <table>
    <thead><tr><th>Size</th><th>Price</th><th>In stock (packs)</th></tr></thead>
    <tbody>${SIZE_KEYS.map(
      (key) => html`<tr>
      <td>${sizeLabel(Number(key))}</td>
      <td><input type="text" inputmode="decimal" name="price_${key}" value="${v.prices[key] ?? ""}" aria-label="Price for ${key} g" placeholder="8.50"></td>
      <td><input type="number" min="0" max="${MAX_STOCK}" name="stock_${key}" value="${v.stocks[key] ?? ""}" aria-label="Stock for ${key} g" placeholder="0">${shownField(v, key)}</td>
    </tr>`,
    )}</tbody>
  </table>
</fieldset>
<fieldset class="variants" data-for="unsized">
  <legend>Price and stock <span class="hint">(teapots and cups)</span></legend>
  <table>
    <thead><tr><th>Price</th><th>In stock (pieces)</th></tr></thead>
    <tbody><tr>
      <td><input type="text" inputmode="decimal" name="price_none" value="${v.prices.none ?? ""}" aria-label="Price" placeholder="24.00"></td>
      <td><input type="number" min="0" max="${MAX_STOCK}" name="stock_none" value="${v.stocks.none ?? ""}" aria-label="Stock" placeholder="0">${shownField(v, "none")}</td>
    </tr></tbody>
  </table>
</fieldset>`;
}

function shownField(v: FormValues, key: string): SafeHtml | string {
  const shown = v.stocksShown[key] ?? "";
  return shown === "" ? "" : html`<input type="hidden" name="stock_shown_${key}" value="${shown}">`;
}

function productForm(ctx: AdminCtx, opts: { product: Product | null; values: FormValues; errors: string[]; notice?: string | null }, status = 200): Response {
  const { product, values: v, errors } = opts;
  const action = product ? `/admin/products/${product.id}` : "/admin/products/new";
  const title = product ? `Edit ${product.name}` : "Add a product";
  const body = html`<p><a href="/admin/products">← Products</a></p>
<h1>${title}</h1>
${errors.length > 0 ? html`<div class="error" role="alert">Please fix this:<ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>` : ""}
<form method="post" action="${action}" enctype="multipart/form-data" class="panel" id="product-form">
  ${csrfField(ctx)}
  <div class="two-col">
    <div>
      <label for="name">Name</label>
      <input type="text" id="name" name="name" value="${v.name}" maxlength="100" required>
      <label for="kind">Kind</label>
      <select id="kind" name="kind">${KINDS.map(
        (k) => html`<option value="${k.id}" data-sized="${k.sized ? "1" : "0"}" ${k.id === v.kind ? "selected" : ""}>${k.name}</option>`,
      )}</select>
      <label for="description">Text <span class="hint">(a blank line starts a new paragraph)</span></label>
      <textarea id="description" name="description" rows="8" maxlength="5000">${v.description}</textarea>
    </div>
    <div>
      ${variantFields(v)}
      <label for="photo">Photo <span class="hint">(JPEG, PNG or WebP, up to 5 MB)</span></label>
      ${product?.imageId ? html`<img class="photo-preview" src="/images/${product.imageId}" alt="">` : ""}
      <input type="file" id="photo" name="photo" accept="image/jpeg,image/png,image/webp">
      ${product?.imageId ? html`<p class="hint">Choose a file only to replace the photo.</p>` : ""}
      <p><input type="checkbox" id="hidden" name="hidden" value="1" ${v.hidden ? "checked" : ""}>
      <label class="inline-label" for="hidden">Hide from the store (we stopped selling it)</label></p>
    </div>
  </div>
  <div class="actions">
    <button>${product ? "Save changes" : "Add product"}</button>
    ${product ? html`<a href="/products/${product.slug}" target="_blank" rel="noopener">See it in the store</a>` : ""}
  </div>
</form>`;
  return htmlResponse(adminPage(ctx, { title, body, notice: opts.notice ?? null }), status);
}

function stockSummary(ctx: AdminCtx, p: Product): SafeHtml {
  return html`${p.variants.map(
    (v) => html`<div>${v.sizeGrams === null ? "" : `${sizeLabel(v.sizeGrams)}: `}${money(ctx, v.priceCents)} · ${
      v.stock > 0 ? `${v.stock} in stock` : html`<span class="stock out">out of stock</span>`
    }</div>`,
  )}`;
}

function productList(ctx: AdminCtx): Response {
  const products = listAllProducts(ctx.deps.db);
  const msg = ctx.url.searchParams.get("msg");
  const notice = msg === "saved" ? "Saved." : msg === "hidden" ? "Hidden from the store." : msg === "shown" ? "Shown in the store again." : null;
  const body = html`<h1>Products</h1>
<p><a class="button" href="/admin/products/new">Add a product</a></p>
${
  products.length === 0
    ? html`<p>No products yet.</p>`
    : html`<table>
  <thead><tr><th></th><th>Name</th><th>Kind</th><th>Price and stock</th><th></th></tr></thead>
  <tbody>${products.map(
    (p) => html`<tr class="${p.hidden ? "muted" : ""}">
    <td>${p.imageId ? html`<img class="thumb" src="/images/${p.imageId}" alt="">` : ""}</td>
    <td><a href="/admin/products/${p.id}">${p.name}</a>${p.hidden ? html` <span class="badge hidden">hidden</span>` : ""}</td>
    <td>${kindName(p.kind)}</td>
    <td>${stockSummary(ctx, p)}</td>
    <td>
      <form method="post" action="/admin/products/${p.id}/visibility" class="inline">
        ${csrfField(ctx)}
        <input type="hidden" name="hidden" value="${p.hidden ? "0" : "1"}">
        <button class="link">${p.hidden ? "Show in store" : "Hide"}</button>
      </form>
    </td>
  </tr>`,
  )}</tbody>
</table>`
}`;
  return htmlResponse(adminPage(ctx, { title: "Products", body, notice }));
}

function loadProduct(id: string | undefined, ctx: AdminCtx): Product {
  const product = /^\d+$/.test(id ?? "") ? getProduct(ctx.deps.db, Number(id)) : null;
  if (!product) throw new HttpError(404, "There is no such product.");
  return product;
}

export function registerProductRoutes(router: AppRouter): void {
  router.get("/admin/products", guarded((ctx) => productList(ctx)));

  router.get("/admin/products/new", guarded((ctx) => productForm(ctx, { product: null, values: EMPTY, errors: [] })));

  router.post(
    "/admin/products/new",
    guarded(async (ctx, _p, form) => {
      const parsed = await parseForm(form!);
      if (!parsed.input) return productForm(ctx, { product: null, values: parsed.values, errors: parsed.errors }, 422);
      const id = createProduct(ctx.deps.db, parsed.input, ctx.deps.clock().toISOString(), parsed.image);
      ctx.deps.log.info(`Product ${id} "${parsed.input.name}" added by ${ctx.admin.email}`);
      return redirect(`/admin/products/${id}?msg=saved`);
    }),
  );

  router.get(
    "/admin/products/:id",
    guarded((ctx, p) => {
      const product = loadProduct(p.id, ctx);
      const msg = ctx.url.searchParams.get("msg");
      const notice =
        msg === "saved"
          ? "Saved."
          : msg === "stock-moved"
            ? "Saved. Orders changed the stock while this page was open, so the store added your change to the new stock. The numbers below are the stock now."
            : null;
      return productForm(ctx, { product, values: valuesFrom(product), errors: [], notice });
    }),
  );

  router.post(
    "/admin/products/:id",
    guarded(async (ctx, p, form) => {
      const product = loadProduct(p.id, ctx);
      const parsed = await parseForm(form!);
      if (!parsed.input) return productForm(ctx, { product, values: parsed.values, errors: parsed.errors }, 422);
      const { stockMoved } = updateProduct(ctx.deps.db, product.id, parsed.input, ctx.deps.clock().toISOString(), parsed.image);
      ctx.deps.log.info(`Product ${product.id} "${parsed.input.name}" changed by ${ctx.admin.email}`);
      return redirect(`/admin/products/${product.id}?msg=${stockMoved ? "stock-moved" : "saved"}`);
    }),
  );

  router.post(
    "/admin/products/:id/visibility",
    guarded((ctx, p, form) => {
      const product = loadProduct(p.id, ctx);
      const hide = form!.get("hidden") === "1";
      setHidden(ctx.deps.db, product.id, hide, ctx.deps.clock().toISOString());
      return redirect(`/admin/products?msg=${hide ? "hidden" : "shown"}`);
    }),
  );
}
