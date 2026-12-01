// Cancel a paid order and give the money back, from the back office.
// The money goes back first. Only then does the order change, so an order is
// never shown as refunded while the payment service still has the money.

import { listUsers } from "../auth.ts";
import type { Deps } from "../context.ts";
import { enqueueEmail, flushOutbox } from "../email/outbox.ts";
import { orderCancelled, refundFailedNotice } from "../email/templates.ts";
import { formatMoney } from "../lib/money.ts";
import { errorInfo } from "../log.ts";
import { cancelPaidOrder, getOrder, getOrderByRefundRef, markRefundFailed, type Order } from "../orders.ts";
import type { RefundFailure, RefundResult } from "./types.ts";

/** The order cannot be cancelled (409), or the payment service did not refund it (502). The order did not change. */
export class RefundError extends Error {
  readonly status: 409 | 502;
  constructor(status: 409 | 502, message: string) {
    super(message);
    this.status = status;
  }
}

const PROVIDER_LABEL: Record<string, string> = { stripe: "Stripe", fake: "the test payment service" };

/** "Stripe" or "the test payment service". With atStart, the first letter is a capital. */
export function providerLabel(name: string, atStart = false): string {
  const label = PROVIDER_LABEL[name] ?? name;
  return atStart ? label.charAt(0).toUpperCase() + label.slice(1) : label;
}

export async function cancelAndRefund(
  deps: Deps,
  orderId: number,
  opts: { by: string; emailCustomer: boolean },
): Promise<Order> {
  const { db, payments, log, clock, config } = deps;
  const order = getOrder(db, orderId);
  if (!order) throw new RefundError(409, "There is no such order.");
  if (order.status !== "paid") {
    throw new RefundError(409, `Order ${order.number} is not waiting to ship, so it cannot be cancelled here.`);
  }
  if (order.paymentProvider !== payments.name) {
    throw new RefundError(
      409,
      `Order ${order.number} was paid through ${providerLabel(order.paymentProvider)}, but the store now uses ` +
        `${providerLabel(payments.name)}. Give the money back there by hand.`,
    );
  }
  if (!order.paymentRef) throw new RefundError(409, `Order ${order.number} has no payment to give back.`);

  let refund: RefundResult;
  try {
    refund = await payments.refund(order.paymentRef, {
      orderId: order.id,
      orderNumber: order.number,
      totalCents: order.totalCents,
    });
  } catch (err) {
    log.error(`Refund for order ${order.number} failed`, errorInfo(err));
    const why = err instanceof Error ? err.message : String(err);
    throw new RefundError(502, `The order did not change. ${providerLabel(payments.name, true)} did not give the money back: ${why}`);
  }

  // The note shows as a warning in the back office, so only unusual things go in.
  const notes: string[] = [];
  if (refund.already) notes.push("The payment was already refunded before, for example in the Stripe dashboard.");
  if (refund.state !== "succeeded") notes.push(`Refund status at ${providerLabel(payments.name)}: ${refund.state}.`);
  const changed = cancelPaidOrder(db, order.id, clock(), {
    ref: refund.ref,
    amountCents: refund.amountCents,
    note: notes.length > 0 ? notes.join(" ") : undefined,
  });
  const fresh = getOrder(db, order.id)!;
  if (!changed) return fresh;

  log.info(`Order ${order.number} cancelled and refunded by ${opts.by}`, { refund: refund.ref, cents: refund.amountCents });
  if (opts.emailCustomer) {
    enqueueEmail(db, { orderId: order.id, kind: "cancelled", to: fresh.email, ...orderCancelled(fresh, config), now: clock() });
    flushOutbox(deps).catch((err) => log.error("email flush failed", errorInfo(err)));
  }
  return fresh;
}

// ---- A refund that fails later ----

/** Stripe's failure_reason in plain words. Other reasons show as Stripe writes them. */
const FAILURE_WHY: Record<string, string> = {
  expired_or_canceled_card: "the card has expired or was closed",
  lost_or_stolen_card: "the card was reported lost or stolen",
  declined: "the customer's bank refused it",
  charge_for_pending_refund_disputed: "the customer disputed the payment at their bank",
  merchant_request: "it was cancelled in the Stripe dashboard",
  canceled: "it was cancelled",
  unknown: "Stripe gives no reason",
};

/** What the shop must do now. In a dispute the bank gives the money back, so paying again would pay twice. */
function failureTodo(reason: string): string {
  if (reason === "charge_for_pending_refund_disputed") {
    return "The bank decides the dispute and gives the customer the money from there. Answer the dispute in the Stripe dashboard. Do not pay the customer back another way, or they get the money twice.";
  }
  return "The customer does not have the money back. Pay it back another way, for example by bank transfer, and tell the customer.";
}

/**
 * The payment service accepted a refund, but it failed later. A person must now
 * pay the customer back another way, so the order gets a note and the shop gets
 * an email. The order stays cancelled, and the stock stays back. Safe to call
 * twice: the payment service can send the same news more than once.
 */
export function refundFailed(deps: Deps, failure: RefundFailure): Order | null {
  const { db, clock, config, log, payments } = deps;
  let order = getOrderByRefundRef(db, failure.ref);
  if (!order && failure.orderId !== null) {
    const byId = getOrder(db, failure.orderId);
    if (byId && byId.paymentProvider === payments.name) order = byId;
  }
  const provider = providerLabel(payments.name, true);
  const why = FAILURE_WHY[failure.reason] ?? `Stripe's reason: ${failure.reason}`;
  const todo = failureTodo(failure.reason);
  const amount = formatMoney(failure.amountCents, { currency: failure.currency, locale: config.locale });

  // Without a shop address, the people who run the shop get it at their login addresses.
  const to = config.shopNotifyEmail ? [config.shopNotifyEmail] : listUsers(db).map((u) => u.email);
  const tell = (o: Order | null) => {
    const mail = refundFailedNotice({ ...failure, provider, why, todo }, o, config);
    for (const addr of to) {
      enqueueEmail(db, { orderId: o?.id ?? null, kind: `refund-failed:${failure.ref}`, to: addr, ...mail, now: clock() });
    }
  };

  if (order) {
    const note = `${provider} could not give ${amount} back: ${why}. ${todo}`;
    if (!markRefundFailed(db, order.id, clock(), { ref: failure.ref, why: note }, tell)) return getOrder(db, order.id);
    order = getOrder(db, order.id)!;
    log.error(`Refund ${failure.ref} for order ${order.number} failed at ${providerLabel(payments.name)}: ${failure.reason}`);
  } else {
    tell(null);
    log.error(`Refund ${failure.ref} failed at ${providerLabel(payments.name)}: ${failure.reason}. It belongs to no order in the store.`);
  }
  if (to.length === 0) log.error("Nobody to email about the failed refund. Set SHOP_NOTIFY_EMAIL.");
  flushOutbox(deps).catch((err) => log.error("email flush failed", errorInfo(err)));
  return order;
}
