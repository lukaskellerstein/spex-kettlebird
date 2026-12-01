// Cancel a paid order and give the money back, from the back office.
// The money goes back first. Only then does the order change, so an order is
// never shown as refunded while the payment service still has the money.

import type { Deps } from "../context.ts";
import { enqueueEmail, flushOutbox } from "../email/outbox.ts";
import { orderCancelled } from "../email/templates.ts";
import { errorInfo } from "../log.ts";
import { cancelPaidOrder, getOrder, type Order } from "../orders.ts";
import type { RefundResult } from "./types.ts";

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
