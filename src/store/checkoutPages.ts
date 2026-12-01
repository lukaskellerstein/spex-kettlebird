import type { AppRouter } from "../app.ts";
import type { Ctx } from "../context.ts";
import { itemName } from "../catalog.ts";
import { html, type SafeHtml } from "../lib/html.ts";
import { formString, HttpError, htmlResponse, readForm, redirect } from "../lib/http.ts";
import {
  attachPayment,
  BasketChangedError,
  cancelOrder,
  checkCustomer,
  createOrder,
  getOrderByToken,
  trackingLink,
  type Customer,
  type FieldErrors,
  type Order,
} from "../orders.ts";
import { refreshPayment } from "../payments/sync.ts";
import { errorInfo } from "../log.ts";
import { legalPage } from "../legal.ts";
import { money, storePage, trackingHtml, vatLine } from "../views/layout.ts";
import { quoteBasket, readBasket, type Quote } from "./basket.ts";
import { freeShippingHint, totalsRows } from "./basketPages.ts";
import {
  abandonPayment,
  forgetOrder,
  heldOrder,
  isPlaced,
  isRememberedOrder,
  orderedQuantities,
  rememberOrder,
  takeOrderFromBasket,
} from "./ownOrder.ts";

const EMPTY: Customer = {
  name: "",
  email: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  postalCode: "",
  city: "",
  note: "",
};

function field(
  name: keyof Customer,
  label: string,
  c: Customer,
  errors: FieldErrors,
  opts: { type?: string; required?: boolean; autocomplete?: string; hint?: string } = {},
): SafeHtml {
  const err = errors[name];
  return html`<label for="${name}">${label}${opts.required === false ? html` <span class="hint">(optional)</span>` : ""}</label>
${opts.hint ? html`<p class="hint">${opts.hint}</p>` : ""}
${err ? html`<p class="error" id="${name}-error">${err}</p>` : ""}
<input type="${opts.type ?? "text"}" id="${name}" name="${name}" value="${c[name]}" ${opts.required === false ? "" : "required"} ${
    opts.autocomplete ? html`autocomplete="${opts.autocomplete}"` : ""
  } ${err ? html`aria-describedby="${name}-error"` : ""}>`;
}

function summary(ctx: Ctx, q: Quote): SafeHtml {
  return html`<div class="panel">
<h2>Your order</h2>
<table>
  <tbody>${q.lines.map(
    (l) => html`<tr><td colspan="2">${l.quantity} × ${l.name}</td><td></td><td class="num">${money(ctx, l.lineTotalCents)}</td></tr>`,
  )}</tbody>
  <tfoot>${totalsRows(ctx, q)}</tfoot>
</table>
${vatLine(ctx)}
${freeShippingHint(ctx, q)}
<p><a href="/basket">Change the basket</a></p>
</div>`;
}

/** Before the customer pays, show where the terms, the right to return, and the privacy note are. */
function legalLinks(): SafeHtml {
  const link = (id: "terms" | "returns" | "privacy", text: string) =>
    html`<a href="${legalPage(id).path}" target="_blank" rel="noopener">${text}</a>`;
  return html`<p class="hint">When you pay, you accept our ${link("terms", "terms of sale")}. You can cancel and send items back as our ${link("returns", "returns page")} explains. Our ${link("privacy", "privacy note")} says what we do with your details.</p>`;
}

/**
 * The checkout form. Its button places the order, so EU law (Consumer Rights Directive,
 * art. 8(2)) wants it to say clearly that the order costs money: "Order and pay".
 */
function checkoutPage(ctx: Ctx, q: Quote, c: Customer, errors: FieldErrors, status = 200): Response {
  const country = ctx.deps.config.country;
  const hasErrors = Object.keys(errors).length > 0;
  const body = html`<h1>Checkout</h1>
<div class="two-col">
<form method="post" action="/checkout" class="panel" novalidate>
  <h2>Where do we send it?</h2>
  <p class="hint">No account needed. We ship only within ${country}.</p>
  ${field("name", "Full name", c, errors, { autocomplete: "name" })}
  ${field("email", "Email", c, errors, { type: "email", autocomplete: "email", hint: "We send the order confirmation here." })}
  ${field("phone", "Phone", c, errors, { type: "tel", required: false, autocomplete: "tel", hint: "Only for the courier, if they need to reach you." })}
  ${field("addressLine1", "Street and house number", c, errors, { autocomplete: "address-line1" })}
  ${field("addressLine2", "Flat, floor, company", c, errors, { required: false, autocomplete: "address-line2" })}
  <div class="row">
    <div>${field("postalCode", "Postal code", c, errors, { autocomplete: "postal-code" })}</div>
    <div>${field("city", "Town or city", c, errors, { autocomplete: "address-level2" })}</div>
  </div>
  <label>Country</label>
  <p>${country}</p>
  <label for="note">Note for us <span class="hint">(optional)</span></label>
  ${errors.note ? html`<p class="error">${errors.note}</p>` : ""}
  <textarea id="note" name="note" rows="3">${c.note}</textarea>
  <div class="actions"><button>Order and pay · ${money(ctx, q.totalCents)}</button></div>
  <p class="hint">You pay on the next page. We keep the items for you for ${ctx.deps.config.orderHoldMinutes} minutes.</p>
  ${legalLinks()}
</form>
${summary(ctx, q)}
</div>`;
  return htmlResponse(
    storePage(ctx, { title: "Checkout", body, error: hasErrors ? "Please check the fields marked below." : null }),
    status,
  );
}

/**
 * The last checkout is placed, and this request just took it out of the basket (see settleLastOrder).
 * The customer is in an old checkout tab, or came Back to it. Show them the order, not a second checkout.
 */
function justPlaced(ctx: Ctx): Response | null {
  return ctx.placedOrder ? redirect(`/order/${ctx.placedOrder.token}?from=payment`) : null;
}

function showCheckout(ctx: Ctx): Response {
  const placed = justPlaced(ctx);
  if (placed) return placed;
  const q = quoteBasket(ctx.deps.db, readBasket(ctx), orderedQuantities(heldOrder(ctx)));
  if (!q.canOrder || q.changes.length > 0) return redirect("/basket");
  return checkoutPage(ctx, q, EMPTY, {});
}

async function submitCheckout(ctx: Ctx): Promise<Response> {
  const { deps } = ctx;
  const form = await readForm(ctx.req);
  const customer: Customer = {
    name: formString(form, "name"),
    email: formString(form, "email"),
    phone: formString(form, "phone"),
    addressLine1: formString(form, "addressLine1"),
    addressLine2: formString(form, "addressLine2"),
    postalCode: formString(form, "postalCode"),
    city: formString(form, "city"),
    note: formString(form, "note"),
  };
  const placed = justPlaced(ctx);
  if (placed) return placed;
  const items = readBasket(ctx);
  const previous = heldOrder(ctx);
  const q = quoteBasket(deps.db, items, orderedQuantities(previous));
  if (!q.canOrder || q.changes.length > 0) return redirect("/basket");
  const errors = checkCustomer(customer);
  if (Object.keys(errors).length > 0) return checkoutPage(ctx, q, customer, errors, 422);

  if (previous) {
    // They left an earlier payment page open (for example with the Back button). This checkout
    // replaces it: stop that payment and take its stock back, so the new order can have it.
    const now = await abandonPayment(deps, previous);
    // They paid it after all, in another tab. Show that order. Do not take a second order.
    if (now.status !== "cancelled") return redirect(`/order/${now.token}?from=payment`);
  }

  let order: Order;
  try {
    order = createOrder(deps.db, {
      items,
      customer,
      currency: deps.config.currency,
      paymentProvider: deps.payments.name,
      now: deps.clock(),
      holdMinutes: deps.config.orderHoldMinutes,
    });
  } catch (err) {
    if (err instanceof BasketChangedError) return redirect("/basket");
    throw err;
  }

  const base = deps.config.baseUrl;
  try {
    const checkout = await deps.payments.createCheckout({
      orderId: order.id,
      orderNumber: order.number,
      email: order.email,
      lines: order.lines.map((l) => ({
        name: itemName(l.productName, l.sizeGrams),
        unitPriceCents: l.unitPriceCents,
        quantity: l.quantity,
      })),
      shippingCents: order.shippingCents,
      totalCents: order.totalCents,
      currency: order.currency,
      successUrl: `${base}/order/${order.token}?from=payment`,
      cancelUrl: `${base}/order/${order.token}/cancel`,
      expiresAt: new Date(order.expiresAt!),
    });
    attachPayment(deps.db, order.id, checkout.ref, checkout.url);
    rememberOrder(ctx, order);
    deps.log.info(`Order ${order.number} created, waiting for payment`);
    return redirect(checkout.url);
  } catch (err) {
    deps.log.error(`Could not start the payment for order ${order.number}`, errorInfo(err));
    cancelOrder(deps.db, order.id, deps.clock());
    throw new HttpError(502, "We could not start the payment. Nothing was charged. Please try again in a minute.");
  }
}

function statusText(ctx: Ctx, o: Order): SafeHtml {
  switch (o.status) {
    case "paid":
      return html`<p class="notice">Thank you! We have your order and your payment. We sent a confirmation to <strong>${o.email}</strong>.</p>`;
    case "shipped":
      if (!o.tracking) return html`<p class="notice">Your order is on its way.</p>`;
      return trackingLink(o.tracking)
        ? html`<p class="notice">Your order is on its way. ${trackingHtml(o.tracking, "Follow your parcel")}</p>`
        : html`<p class="notice">Your order is on its way. Your tracking number: ${trackingHtml(o.tracking)}</p>`;
    case "cancelled":
      if (o.refundFailedAt) {
        return html`<p class="error">This order was cancelled. We could not send the money back to the card or account that you paid with. We will contact you about it.</p>`;
      }
      if (o.refundedAt) {
        return html`<p class="error">This order was cancelled. We sent ${money(ctx, o.refundedCents ?? o.totalCents)} back to the card or account that you paid with.</p>`;
      }
      return html`<p class="error">This order was cancelled. Nothing was charged.</p>`;
    case "pending":
      if (o.expiresAt === null) {
        return html`<p class="notice">Your payment is on its way. We will email you when it arrives.</p>`;
      }
      return html`<p class="notice">We are waiting for your payment.</p>
${o.paymentUrl ? html`<p><a class="button" href="${o.paymentUrl}">Pay now · ${money(ctx, o.totalCents)}</a></p>` : ""}`;
  }
}

async function orderPage(ctx: Ctx, token: string): Promise<Response> {
  let order = getOrderByToken(ctx.deps.db, token);
  if (!order) throw new HttpError(404, "We could not find this order.");
  const fromPayment = ctx.url.searchParams.get("from") === "payment";
  if (fromPayment) {
    // The webhook can be a little late. Ask the payment service now.
    order = await refreshPayment(ctx.deps, order);
    // The order is placed. Now its items leave the basket. An old order's link from the
    // browser history must not touch the basket, so only the last checkout counts.
    if (isPlaced(order) && isRememberedOrder(ctx, order)) takeOrderFromBasket(ctx, order);
  }
  const o = order;
  const body = html`<h1>Order ${o.number}</h1>
${statusText(ctx, o)}
<div class="two-col">
  <div class="panel">
    <h2>Items</h2>
    <table>
      <tbody>${o.lines.map(
        (l) =>
          html`<tr><td colspan="2">${l.quantity} × ${itemName(l.productName, l.sizeGrams)}</td><td></td><td class="num">${money(ctx, l.lineTotalCents)}</td></tr>`,
      )}</tbody>
      <tfoot>
        <tr><td colspan="3">Subtotal</td><td class="num">${money(ctx, o.subtotalCents)}</td></tr>
        <tr><td colspan="3">Shipping</td><td class="num">${o.shippingCents === 0 ? "Free" : money(ctx, o.shippingCents)}</td></tr>
        <tr class="total"><td colspan="3">Total</td><td class="num">${money(ctx, o.totalCents)}</td></tr>
      </tfoot>
    </table>
  </div>
  <div class="panel">
    <h2>Ship to</h2>
    <pre class="address">${[o.name, o.addressLine1, o.addressLine2, `${o.postalCode} ${o.city}`, ctx.deps.config.country]
      .filter(Boolean)
      .join("\n")}</pre>
  </div>
</div>`;
  const res = htmlResponse(storePage(ctx, { title: `Order ${o.number}`, body }));
  res.headers.set("cache-control", "no-store");
  return res;
}

/** The customer left the payment page without paying. */
async function cancelFromPayment(ctx: Ctx, token: string): Promise<Response> {
  const { deps } = ctx;
  const order = getOrderByToken(deps.db, token);
  if (!order) throw new HttpError(404, "We could not find this order.");
  // Maybe they paid after all, in another tab. Then the order is placed, and the basket can go.
  const now = await abandonPayment(deps, order);
  if (isPlaced(now)) return redirect(`/order/${token}?from=payment`);
  if (isRememberedOrder(ctx, now)) forgetOrder(ctx);
  return redirect("/basket?msg=cancelled");
}

export function registerCheckoutRoutes(router: AppRouter): void {
  router.get("/checkout", (ctx) => showCheckout(ctx));
  router.post("/checkout", (ctx) => submitCheckout(ctx));
  router.get("/order/:token", (ctx, p) => orderPage(ctx, p.token!));
  router.get("/order/:token/cancel", (ctx, p) => cancelFromPayment(ctx, p.token!));
}
