import type { AppRouter } from "../app.ts";
import type { Ctx } from "../context.ts";
import { getVariants, itemName } from "../catalog.ts";
import { html, type SafeHtml } from "../lib/html.ts";
import { formString, htmlResponse, readForm, redirect } from "../lib/http.ts";
import { money, storePage, vatLine } from "../views/layout.ts";
import { addToBasket, MAX_QUANTITY, quoteBasket, readBasket, setQuantity, writeBasket, type Quote } from "./basket.ts";

const MESSAGES: Record<string, string> = {
  added: "Added to your basket.",
  updated: "Your basket is up to date.",
  removed: "Removed from your basket.",
  cancelled: "The payment was cancelled. Your basket is still here.",
};

function positiveInt(text: string): number | null {
  if (!/^\d{1,9}$/.test(text)) return null;
  const n = Number(text);
  return n > 0 ? n : null;
}

/** Totals table, used on the basket and the checkout page. */
export function totalsRows(ctx: Ctx, q: Quote): SafeHtml {
  return html`<tr><td colspan="3">Subtotal</td><td class="num">${money(ctx, q.subtotalCents)}</td></tr>
<tr><td colspan="3">Shipping within ${ctx.deps.config.country}</td><td class="num">${q.shippingCents === 0 ? "Free" : money(ctx, q.shippingCents)}</td></tr>
<tr class="total"><td colspan="3">Total</td><td class="num">${money(ctx, q.totalCents)}</td></tr>`;
}

export function freeShippingHint(ctx: Ctx, q: Quote): SafeHtml {
  if (q.freeShippingRemainingCents === null || q.freeShippingRemainingCents <= 0) return html``;
  return html`<p class="hint">Add ${money(ctx, q.freeShippingRemainingCents)} more for free shipping.</p>`;
}

function basketPage(ctx: Ctx): Response {
  const items = readBasket(ctx);
  const q = quoteBasket(ctx.deps.db, items);
  if (q.changes.length > 0) writeBasket(ctx, q.items);
  const notice = MESSAGES[ctx.url.searchParams.get("msg") ?? ""] ?? null;
  const error = q.changes.length > 0 ? q.changes.join(" ") : null;

  const body =
    q.lines.length === 0
      ? html`<h1>Your basket</h1><p>Your basket is empty.</p><p><a class="button" href="/">See our teas</a></p>`
      : html`<h1>Your basket</h1>
<form method="post" action="/basket/update">
<table>
  <thead><tr><th></th><th>Item</th><th class="num">Quantity</th><th class="num">Price</th></tr></thead>
  <tbody>
  ${q.lines.map(
    (l) => html`<tr>
    <td>${l.imageId ? html`<img class="thumb" src="/images/${l.imageId}" alt="">` : ""}</td>
    <td><a href="/products/${l.slug}">${l.name}</a><br><span class="hint">${money(ctx, l.unitPriceCents)} each</span></td>
    <td class="num">
      <label class="inline-label" for="q${l.variantId}"><span class="hint">Quantity</span></label>
      <input class="qty" type="number" id="q${l.variantId}" name="qty_${l.variantId}" value="${l.quantity}" min="0" max="${Math.min(l.stock, MAX_QUANTITY)}">
      <button class="link" name="remove" value="${l.variantId}">Remove</button>
    </td>
    <td class="num">${money(ctx, l.lineTotalCents)}</td>
  </tr>`,
  )}
  </tbody>
  <tfoot>${totalsRows(ctx, q)}</tfoot>
</table>
${vatLine(ctx)}
${freeShippingHint(ctx, q)}
<div class="actions">
  <button class="secondary" name="update" value="1">Update basket</button>
  <a class="button" href="/checkout">Go to checkout</a>
  <a href="/">Keep shopping</a>
</div>
</form>`;
  return htmlResponse(storePage(ctx, { title: "Basket", body, notice, error }));
}

async function addItem(ctx: Ctx): Promise<Response> {
  const form = await readForm(ctx.req);
  const variantId = positiveInt(formString(form, "variant"));
  const quantity = Math.min(positiveInt(formString(form, "quantity")) ?? 1, MAX_QUANTITY);
  if (variantId === null) return redirect("/basket");
  const v = getVariants(ctx.deps.db, [variantId]).get(variantId);
  if (!v || v.hidden || v.stock <= 0) {
    return htmlResponse(
      storePage(ctx, {
        title: "Basket",
        body: html`<h1>Sorry</h1><p>${v ? `${itemName(v.productName, v.sizeGrams)} is out of stock.` : "We do not sell this item any more."}</p><p><a href="/">Back to the store</a></p>`,
      }),
      409,
    );
  }
  const items = addToBasket(readBasket(ctx), variantId, quantity);
  // Never keep more in the basket than we have.
  writeBasket(
    ctx,
    items.map((i) => (i.variantId === variantId ? { variantId, quantity: Math.min(i.quantity, v.stock) } : i)),
  );
  return redirect("/basket?msg=added");
}

async function updateBasket(ctx: Ctx): Promise<Response> {
  const form = await readForm(ctx.req);
  let items = readBasket(ctx);
  const remove = positiveInt(formString(form, "remove"));
  if (remove !== null) {
    writeBasket(ctx, setQuantity(items, remove, 0));
    return redirect("/basket?msg=removed");
  }
  for (const item of items) {
    const text = formString(form, `qty_${item.variantId}`);
    if (!/^\d{1,3}$/.test(text)) continue;
    items = setQuantity(items, item.variantId, Number(text));
  }
  writeBasket(ctx, items);
  return redirect("/basket?msg=updated");
}

export function registerBasketRoutes(router: AppRouter): void {
  router.get("/basket", (ctx) => basketPage(ctx));
  router.post("/basket/add", (ctx) => addItem(ctx));
  router.post("/basket/update", (ctx) => updateBasket(ctx));
}
