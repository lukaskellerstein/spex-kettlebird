// Bring an order up to date with what the payment service says.
// Webhooks, the return page, the cancel page and the minute job all use this,
// so an order ends up right no matter which signal comes first.

import type { Deps } from "../context.ts";
import { addAdminNote, cancelOrder, getOrder, markPaid, markProcessing, type Order } from "../orders.ts";
import { enqueueEmail, flushOutbox } from "../email/outbox.ts";
import { orderConfirmation, shopNotice } from "../email/templates.ts";
import { errorInfo } from "../log.ts";
import { getLegalText, getVatMode, vatNote } from "../legal.ts";
import type { PaymentStatus } from "./types.ts";

export function applyPaymentStatus(deps: Deps, orderId: number, status: PaymentStatus): Order | null {
  const { db, clock, config, log } = deps;
  const order = getOrder(db, orderId);
  if (!order) return null;

  switch (status.state) {
    case "paid": {
      if (
        (status.amountCents !== undefined && status.amountCents !== order.totalCents) ||
        (status.currency !== undefined && status.currency.toUpperCase() !== order.currency)
      ) {
        // Never mark an order paid for the wrong amount. A human must look at it.
        log.error(`Order ${order.number}: paid amount does not match`, {
          expected: order.totalCents,
          got: status.amountCents,
          currency: status.currency,
        });
        if (order.status === "pending") {
          addAdminNote(db, orderId, `Payment amount did not match (${status.amountCents} ${status.currency}). Check the payment service.`);
          markProcessing(db, orderId);
        }
        break;
      }
      const changed = markPaid(db, orderId, clock(), (paid) => {
        const mail = orderConfirmation(paid, config, {
          vatNote: vatNote(getVatMode(db)),
          returnsText: getLegalText(db, "returns"),
        });
        enqueueEmail(db, { orderId, kind: "confirmation", to: paid.email, ...mail, now: clock() });
        if (config.shopNotifyEmail) {
          const notice = shopNotice(paid, config);
          enqueueEmail(db, { orderId, kind: "shop-notice", to: config.shopNotifyEmail, ...notice, now: clock() });
        }
      });
      if (changed) {
        log.info(`Order ${order.number} is paid`);
        flushOutbox(deps).catch((err) => log.error("email flush failed", errorInfo(err)));
      }
      break;
    }
    case "processing":
      markProcessing(db, orderId);
      break;
    case "failed":
    case "expired":
      if (cancelOrder(db, orderId, clock())) log.info(`Order ${order.number} cancelled: payment ${status.state}`);
      break;
    case "open":
      break;
  }
  return getOrder(db, orderId);
}

/** Ask the payment service about this order, then apply the answer. */
export async function refreshPayment(deps: Deps, order: Order): Promise<Order> {
  if (order.status !== "pending" || !order.paymentRef || order.paymentProvider !== deps.payments.name) return order;
  try {
    const status = await deps.payments.getStatus(order.paymentRef);
    return applyPaymentStatus(deps, order.id, status) ?? order;
  } catch (err) {
    deps.log.warn(`Could not check the payment for order ${order.number}`, errorInfo(err));
    return order;
  }
}
