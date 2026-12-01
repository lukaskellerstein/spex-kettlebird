import type { AppRouter } from "../app.ts";
import type { Ctx } from "../context.ts";
import { getVariants, itemName } from "../catalog.ts";
import { html, type SafeHtml } from "../lib/html.ts";
import { formString, htmlResponse, readForm, redirect } from "../lib/http.ts";
import { money, storePage, vatLine } from "../views/layout.ts";
import { addToBasket, MAX_QUANTITY, quoteBasket, readBasket, setQuantity, writeBasket, type BasketLine, type Quote } from "./basket.ts";
import { heldOrder, orderedQuantities } from "./ownOrder.ts";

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

function basketRow(ctx: Ctx, l: BasketLine): SafeHtml {
  // A line with a problem keeps the customer's quantity, so its input must accept it.
  const max = l.problem === null ? Math.min(l.available, MAX_QUANTITY) : MAX_QUANTITY;
  return html`<tr${l.problem === null ? "" : html` class="muted"`}>
    <td>${l.imageId ? html`<img class="thumb" src="/images/${l.imageId}" alt="">` : ""}</td>
    <td>${l.hidden ? l.name : html`<a href="/products/${l.slug}">${l.name}</a>`}<br><span class="hint">${money(ctx, l.unitPriceCents)} each</span>${
      l.problem === null ? "" : html`<br><span class="stock out">${l.problem}</span>`
    }</td>
    <td class="num">
      <label class="inline-label" for="q${l.variantId}"><span class="hint">Quantity</span></label>
      <input class="qty" type="number" id="q${l.variantId}" name="qty_${l.variantId}" value="${l.quantity}" min="0" max="${max}">
      <button class="link" name="remove" value="${l.variantId}">Remove</button>
    </td>
    <td class="num">${l.problem === null ? money(ctx, l.lineTotalCents) : html`<span class="hint">Not in the total</span>`}</td>
  </tr>`;
}

function basketPage(ctx: Ctx): Response {
  const items = readBasket(ctx);
  const q = quoteBasket(ctx.deps.db, items, orderedQuantities(heldOrder(ctx)));
  // Only items that are gone for good leave the basket. Everything else waits for the customer.
  if (q.changes.length > 0) writeBasket(ctx, q.items);
  const notice = MESSAGES[ctx.url.searchParams.get("msg") ?? ""] ?? null;
  const blocked = q.lines.length > 0 && !q.canOrder;
  const errors = [
    ...q.changes,
    ...(blocked
      ? ["Some items cannot be ordered right now. They stay in your basket. To go to checkout, remove them or lower the quantity."]
      : []),
  ];
  const someOrderable = q.lines.some((l) => l.problem === null);

  const body =
    q.lines.length === 0
      ? html`<h1>Your basket</h1><p>Your basket is empty.</p><p><a class="button" href="/">See our teas</a></p>`
      : html`<h1>Your basket</h1>
<form method="post" action="/basket/update">
<table>
  <thead><tr><th></th><th>Item</th><th class="num">Quantity</th><th class="num">Price</th></tr></thead>
  <tbody>
  ${q.lines.map((l) => basketRow(ctx, l))}
  </tbody>
  ${someOrderable ? html`<tfoot>${totalsRows(ctx, q)}</tfoot>` : ""}
</table>
${someOrderable ? vatLine(ctx) : ""}
${freeShippingHint(ctx, q)}
<div class="actions">
  <button class="secondary" name="update" value="1">Update basket</button>
  ${q.canOrder ? html`<a class="button" href="/checkout">Go to checkout</a>` : ""}
  <a href="/">Keep shopping</a>
</div>
</form>`;
  return htmlResponse(storePage(ctx, { title: "Basket", body, notice, error: errors.length > 0 ? errors.join(" ") : null }));
}

async function addItem(ctx: Ctx): Promise<Response> {
  const form = await readForm(ctx.req);
  const variantId = positiveInt(formString(form, "variant"));
  const quantity = Math.min(positiveInt(formString(form, "quantity")) ?? 1, MAX_QUANTITY);
  if (variantId === null) return redirect("/basket");
  const v = getVariants(ctx.deps.db, [variantId]).get(variantId);
  // What the customer's own unpaid order holds is theirs, so they can add it again.
  const available = v ? v.stock + (orderedQuantities(heldOrder(ctx)).get(variantId) ?? 0) : 0;
  if (!v || v.hidden || available <= 0) {
    return htmlResponse(
      storePage(ctx, {
        title: "Basket",
        body: html`<h1>Sorry</h1><p>${v ? `${itemName(v.productName, v.sizeGrams)} is out of stock.` : "We do not sell this item any more."}</p><p><a href="/">Back to the store</a></p>`,
      }),
      409,
    );
  }
  const items = readBasket(ctx);
  const before = items.find((i) => i.variantId === variantId)?.quantity ?? 0;
  // Never add more than we have. But never lower what is in the basket already: that is the customer's.
  const wanted = Math.max(before, Math.min(before + quantity, available));
  writeBasket(ctx, before === 0 ? addToBasket(items, variantId, wanted) : setQuantity(items, variantId, wanted));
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
