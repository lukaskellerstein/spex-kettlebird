// The last checkout in this browser.
//
// While its payment page is open, the order holds its items. Those items are the
// customer's, so the basket counts them as available to this customer. Without this,
// a customer who leaves the payment page with the Back button sees their own items
// as "out of stock" until the hold ends.

import type { Ctx, Deps } from "../context.ts";
import { serializeCookie } from "../lib/http.ts";
import { errorInfo } from "../log.ts";
import { cancelOrder, getOrder, getOrderByToken, type Order } from "../orders.ts";
import { refreshPayment } from "../payments/sync.ts";

export const ORDER_COOKIE = "kb_order";

export function rememberOrder(ctx: Ctx, order: Order): void {
  const seconds = order.expiresAt ? Math.ceil((Date.parse(order.expiresAt) - ctx.deps.clock().getTime()) / 1000) : 0;
  if (seconds <= 0) return;
  ctx.setCookies.push(serializeCookie(ORDER_COOKIE, order.token, { maxAgeSeconds: seconds, secure: ctx.deps.config.production }));
  ctx.cookies.set(ORDER_COOKIE, order.token);
}

export function forgetOrder(ctx: Ctx): void {
  if (!ctx.cookies.has(ORDER_COOKIE)) return;
  ctx.setCookies.push(serializeCookie(ORDER_COOKIE, "", { maxAgeSeconds: 0, secure: ctx.deps.config.production }));
  ctx.cookies.delete(ORDER_COOKIE);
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

/**
 * The last checkout in this browser is placed (paid, or a slow payment is on its way),
 * but the customer never came back from the payment page, so the basket is still full.
 * Checkout must not take the same order twice.
 */
export function placedOrder(ctx: Ctx): Order | null {
  const order = rememberedOrder(ctx);
  return order && isPlaced(order) ? order : null;
}

/** Paid, or the customer finished and a slow payment is on its way. Its basket is done. */
export function isPlaced(order: Order): boolean {
  return order.status === "paid" || order.status === "shipped" || (order.status === "pending" && order.expiresAt === null);
}

/** The stock that an order holds: variant id -> quantity. */
export function heldStock(order: Order | null): Map<number, number> {
  const held = new Map<number, number>();
  for (const l of order?.lines ?? []) {
    if (l.variantId !== null) held.set(l.variantId, (held.get(l.variantId) ?? 0) + l.quantity);
  }
  return held;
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
