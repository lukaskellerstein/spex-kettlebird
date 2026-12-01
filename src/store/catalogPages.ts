import type { AppRouter } from "../app.ts";
import type { Ctx } from "../context.ts";
import {
  KINDS,
  getImage,
  getProductBySlug,
  inStock,
  kindName,
  listVisibleProducts,
  lowestPrice,
  sizeLabel,
  type Product,
} from "../catalog.ts";
import { html, paragraphs, type SafeHtml } from "../lib/html.ts";
import { HttpError, htmlResponse } from "../lib/http.ts";
import { money, storePage } from "../views/layout.ts";

export function productImage(imageId: number | null, alt: string): SafeHtml {
  return imageId
    ? html`<img src="/images/${imageId}" alt="${alt}" loading="lazy">`
    : html`<div class="placeholder" aria-hidden="true">&#127861;</div>`;
}

function excerpt(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return flat.slice(0, flat.lastIndexOf(" ", max)) + "…";
}

function priceText(ctx: Ctx, p: Product): string {
  const prices = new Set(p.variants.map((v) => v.priceCents));
  return prices.size > 1 ? `from ${money(ctx, lowestPrice(p))}` : money(ctx, lowestPrice(p));
}

function stockBadge(available: boolean): SafeHtml {
  return available ? html`<span class="stock in">In stock</span>` : html`<span class="stock out">Out of stock</span>`;
}

function card(ctx: Ctx, p: Product): SafeHtml {
  return html`<article class="card">
  <a class="cover" href="/products/${p.slug}">${productImage(p.imageId, p.name)}</a>
  <div class="body">
    <h3><a href="/products/${p.slug}">${p.name}</a></h3>
    <p>${excerpt(p.description)}</p>
    <div class="meta"><span class="price">${priceText(ctx, p)}</span>${stockBadge(inStock(p))}</div>
  </div>
</article>`;
}

function homePage(ctx: Ctx): Response {
  const products = listVisibleProducts(ctx.deps.db);
  const sections = KINDS.map((kind) => {
    const items = products.filter((p) => p.kind === kind.id);
    if (items.length === 0) return "";
    return html`<section id="${kind.id}">
  <h2>${kind.name}</h2>
  <div class="grid">${items.map((p) => card(ctx, p))}</div>
</section>`;
  });
  const body = html`<h1>Loose-leaf tea, packed by hand</h1>
<p class="intro">Green, black, oolong and herbal teas, and a few teapots and cups. No account needed: put what you like in the basket and pay online. We ship within ${ctx.deps.config.country}.</p>
${products.length === 0 ? html`<p>We are filling the shelves. Please come back soon.</p>` : sections}`;
  return htmlResponse(storePage(ctx, { title: ctx.deps.config.shopName, body }));
}

function productPage(ctx: Ctx, slug: string): Response {
  const p = getProductBySlug(ctx.deps.db, slug);
  if (!p || p.hidden || p.variants.length === 0) throw new HttpError(404, "We could not find this product.");
  const available = inStock(p);
  const firstInStock = p.variants.find((v) => v.stock > 0);
  const sized = p.variants.some((v) => v.sizeGrams !== null);

  const picker = sized
    ? html`<fieldset>
  <legend>Size</legend>
  ${p.variants.map(
    (v) => html`<div class="choice${v.stock > 0 ? "" : " disabled"}">
    <input type="radio" name="variant" id="v${v.id}" value="${v.id}" ${v.stock > 0 ? "" : "disabled"} ${v.id === firstInStock?.id ? "checked" : ""} required>
    <label class="inline-label" for="v${v.id}">${sizeLabel(v.sizeGrams)} · <strong>${money(ctx, v.priceCents)}</strong> ${v.stock > 0 ? "" : html`<span class="stock out">· Out of stock</span>`}</label>
  </div>`,
  )}
</fieldset>`
    : html`<p class="price">${money(ctx, p.variants[0]!.priceCents)}</p>
${firstInStock ? html`<input type="hidden" name="variant" value="${firstInStock.id}">` : ""}`;

  const body = html`<p><a href="/#${p.kind}">← ${kindName(p.kind)}</a></p>
<div class="product">
  <div class="photo">${productImage(p.imageId, p.name)}</div>
  <div>
    <p class="kind-label">${kindName(p.kind)}</p>
    <h1>${p.name}</h1>
    ${paragraphs(p.description)}
    <form class="buy" method="post" action="/basket/add">
      ${picker}
      ${
        available
          ? html`<label for="quantity">Quantity</label>
      <input class="qty" type="number" id="quantity" name="quantity" value="1" min="1" max="99" required>
      <div class="actions"><button>Add to basket</button>${stockBadge(true)}</div>`
          : html`<p>${stockBadge(false)} We are out of this right now.</p>`
      }
    </form>
  </div>
</div>`;
  return htmlResponse(storePage(ctx, { title: p.name, body }));
}

function imageResponse(ctx: Ctx, idText: string): Response {
  const id = Number(idText);
  const img = Number.isInteger(id) && id > 0 ? getImage(ctx.deps.db, id) : null;
  if (!img) throw new HttpError(404, "Image not found.");
  // An image id never gets new content (a new upload gets a new id), so browsers can keep it.
  return new Response(img.data as Uint8Array<ArrayBuffer>, {
    headers: {
      "content-type": img.contentType,
      "cache-control": "public, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}

export function registerCatalogRoutes(router: AppRouter): void {
  router.get("/", (ctx) => homePage(ctx));
  router.get("/products/:slug", (ctx, p) => productPage(ctx, p.slug!));
  router.get("/images/:id", (ctx, p) => imageResponse(ctx, p.id!));
}
