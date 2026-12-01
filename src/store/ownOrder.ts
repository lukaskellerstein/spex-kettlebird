// The last checkout in this browser.
//
// While its payment page is open, the order holds its items. Those items are the
// customer's, so the basket counts them as available to this customer. Without this,
// a customer who leaves the payment page with the Back button sees their own items
// as "out of stock" until the hold ends.
//
// The cookie lasts as long as the basket. A customer can pay and close the tab before
// the payment service sends them back to the thank-you page. When they come back days
// later, the cookie tells the store that this basket is ordered already.

import type { Ctx, Deps } from "../context.ts";
import { serializeCookie } from "../lib/http.ts";
import { errorInfo } from "../log.ts";
import { cancelOrder, getOrder, getOrderByToken, type Order } from "../orders.ts";
import { refreshPayment } from "../payments/sync.ts";
import { BASKET_MAX_AGE_SECONDS, readBasket, writeBasket } from "./basket.ts";

export const ORDER_COOKIE = "kb_order";

export function rememberOrder(ctx: Ctx, order: Order): void {
  ctx.setCookies.push(
    serializeCookie(ORDER_COOKIE, order.token, { maxAgeSeconds: BASKET_MAX_AGE_SECONDS, secure: ctx.deps.config.production }),
  );
  ctx.cookies.set(ORDER_COOKIE, order.token);
}

export function forgetOrder(ctx: Ctx): void {
  if (!ctx.cookies.has(ORDER_COOKIE)) return;
  ctx.setCookies.push(serializeCookie(ORDER_COOKIE, "", { maxAgeSeconds: 0, secure: ctx.deps.config.production }));
  ctx.cookies.delete(ORDER_COOKIE);
}

/** True if this order is the last checkout in this browser. */
export function isRememberedOrder(ctx: Ctx, order: Order): boolean {
  return ctx.cookies.get(ORDER_COOKIE) === order.token;
}

function rememberedOrder(ctx: Ctx): Order | null {
  const token = ctx.cookies.get(ORDER_COOKIE);
  return token ? getOrderByToken(ctx.deps.db, token) : null;
}

/** This customer's unpaid order that still holds stock, or null. */
export function heldOrder(ctx: Ctx): Order | null {
  const order = rememberedOrder(ctx);
  return order && order.status === "pending" && order.expiresAt !== null ? order : null;
}

/** Paid, or the customer finished and a slow payment is on its way. Its basket is done. */
export function isPlaced(order: Order): boolean {
  return order.status === "paid" || order.status === "shipped" || (order.status === "pending" && order.expiresAt === null);
}

/** What an order has: variant id -> quantity. For an unpaid order, that is the stock it holds. */
export function orderedQuantities(order: Order | null): Map<number, number> {
  const quantities = new Map<number, number>();
  for (const l of order?.lines ?? []) {
    if (l.variantId !== null) quantities.set(l.variantId, (quantities.get(l.variantId) ?? 0) + l.quantity);
  }
  return quantities;
}

/**
 * The order is placed. Take what it has out of the basket, and forget the order.
 * Items that the customer added after the checkout stay in the basket.
 */
export function takeOrderFromBasket(ctx: Ctx, order: Order): void {
  const ordered = orderedQuantities(order);
  const left = readBasket(ctx)
    .map((i) => ({ variantId: i.variantId, quantity: i.quantity - (ordered.get(i.variantId) ?? 0) }))
    .filter((i) => i.quantity > 0);
  writeBasket(ctx, left);
  forgetOrder(ctx);
}

/**
 * Before a store page, look at the last checkout in this browser.
 * - Placed: the customer paid, but did not see the thank-you page. Take the order out of
 *   the basket, so they cannot order it a second time, and say so on this page (or, after
 *   a form post, on the page that it redirects to).
 * - Cancelled, or gone: forget it. The basket stays as it is.
 * - Waiting for payment: keep it. It holds the customer's items.
 */
export function settleLastOrder(ctx: Ctx): void {
  takeCarriedNotice(ctx);
  if (!ctx.cookies.has(ORDER_COOKIE)) return;
  const order = rememberedOrder(ctx);
  if (order && isPlaced(order)) {
    takeOrderFromBasket(ctx, order);
    ctx.placedOrder = order;
    ctx.placedNotice = order;
  } else if (!order || order.status !== "pending") {
    forgetOrder(ctx);
  }
}

// The "your order is placed" notice, on its way through a redirect.
//
// A form post (for example Add to basket) answers with a redirect. If that post took a placed
// order out of the basket, the customer sees the next page, not this one. This short cookie
// takes the notice there. It holds the order's token, like ORDER_COOKIE.

export const PLACED_COOKIE = "kb_placed";
const PLACED_COOKIE_SECONDS = 5 * 60;

/** A form post just before this request took a placed order out of the basket. Say so on this page. */
function takeCarriedNotice(ctx: Ctx): void {
  const token = ctx.cookies.get(PLACED_COOKIE);
  if (token === undefined) return;
  setPlacedCookie(ctx, "", 0);
  const order = token ? getOrderByToken(ctx.deps.db, token) : null;
  if (order && isPlaced(order)) ctx.placedNotice = order;
}

/**
 * After a store request. If it redirects to another store page, that page tells the customer
 * about the placed order. The order's own page needs no notice: it shows the order.
 */
export function passOnPlacedNotice(ctx: Ctx, res: Response): void {
  const order = ctx.placedNotice;
  const next = res.headers.get("location");
  if (!order || !next || res.status < 300 || res.status > 399) return;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/order/")) return;
  setPlacedCookie(ctx, order.token, PLACED_COOKIE_SECONDS);
}

/** One Set-Cookie for this name: passing the notice on replaces the delete from takeCarriedNotice. */
function setPlacedCookie(ctx: Ctx, value: string, maxAgeSeconds: number): void {
  const earlier = ctx.setCookies.findIndex((c) => c.startsWith(`${PLACED_COOKIE}=`));
  if (earlier >= 0) ctx.setCookies.splice(earlier, 1);
  ctx.setCookies.push(serializeCookie(PLACED_COOKIE, value, { maxAgeSeconds, secure: ctx.deps.config.production }));
  if (maxAgeSeconds === 0) ctx.cookies.delete(PLACED_COOKIE);
}

/**
 * The customer will not finish this payment. Stop it, and give the stock back.
 * Returns the order as it is now. It can be paid after all, if they paid in another tab.
 */
export async function abandonPayment(deps: Deps, order: Order): Promise<Order> {
  if (order.status !== "pending" || !order.paymentRef) return order;
  try {
    await deps.payments.cancel(order.paymentRef);
  } catch (err) {
    deps.log.warn(`Could not cancel the payment for order ${order.number}`, errorInfo(err));
  }
  const fresh = await refreshPayment(deps, order);
  if (fresh.status === "pending" && fresh.expiresAt !== null) cancelOrder(deps.db, order.id, deps.clock());
  return getOrder(deps.db, order.id) ?? fresh;
}
