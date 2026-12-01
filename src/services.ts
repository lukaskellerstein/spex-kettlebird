import type { Config } from './config.ts';
import type { Db } from './db.ts';
import type { Mailer } from './mail/mailer.ts';
import {
  newOrderForShopEmail,
  orderConfirmationEmail,
  orderShippedEmail,
  withdrawalForShopEmail,
  withdrawalReceivedEmail,
} from './mail/templates.ts';
import {
  cancelOrder,
  forgetUnpaidOrdersBefore,
  getOrder,
  getOrderItems,
  markPaid,
  pendingOrdersCreatedBefore,
  setPayment,
  type Order,
} from './orders.ts';
import type { PaymentProvider } from './payments/provider.ts';
import { getSeller } from './seller.ts';
import type { Withdrawal } from './withdrawals.ts';

export type Services = {
  db: Db;
  config: Config;
  payments: PaymentProvider;
  mailer: Mailer;
};

/** Opens a payment at the provider. Returns the provider page for the customer. */
export async function startPayment(s: Services, order: Order): Promise<string> {
  try {
    const payment = await s.payments.createPayment({
      orderNumber: order.number,
      amount: order.total,
      currency: 'CZK',
      description: `${s.config.shopName} – objednávka ${order.number}`,
      customerEmail: order.customer.email,
      returnUrl: `${s.config.baseUrl}/objednavka/${order.publicToken}/navrat`,
      notifyUrl: `${s.config.baseUrl}/platba/notifikace`,
    });
    setPayment(s.db, order.id, payment.paymentId, payment.redirectUrl);
    return payment.redirectUrl;
  } catch (err) {
    cancelOrder(s.db, order.id, 'Platbu se nepodařilo založit.');
    throw err;
  }
}

/**
 * Asks the provider for the payment status and moves the order on.
 * Safe to call many times, and from two places at once.
 */
export async function syncPayment(s: Services, order: Order): Promise<Order> {
  // An order paid through an earlier provider cannot be checked with the current one.
  if (!order.paymentId || order.paymentProvider !== s.payments.name) return order;
  const status = await s.payments.getStatus(order.paymentId);
  if (status === 'paid') {
    if (markPaid(s.db, order.id)) await sendPaidEmails(s, order.id);
  } else if (status === 'failed') {
    cancelOrder(s.db, order.id, 'Platba se nezdařila.');
  } else if (status === 'cancelled') {
    cancelOrder(s.db, order.id, 'Platba byla zrušena.');
  }
  return getOrder(s.db, order.id)!;
}

/**
 * Cancels an order that waits for payment, and puts its items back in stock.
 * Before that, it asks the provider once more, in case a notification got
 * lost, and closes the payment there, so that it cannot be paid later.
 *
 * Returns true if this call cancelled the order. Throws if the provider cannot
 * close the payment: then the order and its stock stay as they are, because
 * the customer can still pay.
 */
export async function closeUnpaidOrder(s: Services, order: Order, reason: string): Promise<boolean> {
  if (order.paymentId && order.paymentProvider === s.payments.name) {
    let status: string = 'pending';
    try {
      status = await s.payments.getStatus(order.paymentId);
    } catch (err) {
      console.error(`Payment status for ${order.number} failed:`, err);
    }
    if (status !== 'pending') {
      await syncPayment(s, order);
      return false;
    }
    await s.payments.cancel(order.paymentId);
  }
  return cancelOrder(s.db, order.id, reason);
}

/** Cancels orders that waited for payment longer than the limit. See closeUnpaidOrder(). */
export async function expireUnpaidOrders(s: Services, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - s.config.unpaidOrderMinutes * 60_000).toISOString();
  let cancelled = 0;
  for (const order of pendingOrdersCreatedBefore(s.db, cutoff)) {
    try {
      if (await closeUnpaidOrder(s, order, 'Platba nepřišla včas.')) cancelled++;
    } catch (err) {
      // The next round (every minute) tries again.
      console.error(`Closing unpaid order ${order.number} failed, will try again:`, err);
    }
  }
  return cancelled;
}

async function sendPaidEmails(s: Services, orderId: number): Promise<void> {
  const order = getOrder(s.db, orderId)!;
  const items = getOrderItems(s.db, orderId);
  await sendSafely(s, orderConfirmationEmail(order, items, s.config, getSeller(s.db)));
  await sendSafely(s, newOrderForShopEmail(order, items, s.config));
}

export async function sendShippedEmail(s: Services, orderId: number): Promise<void> {
  const order = getOrder(s.db, orderId)!;
  await sendSafely(s, orderShippedEmail(order, getOrderItems(s.db, orderId), s.config, getSeller(s.db)));
}

/** The receipt to the customer at once, and a note to the owners. */
export async function sendWithdrawalEmails(s: Services, w: Withdrawal): Promise<void> {
  const order = getOrder(s.db, w.orderId)!;
  await sendSafely(s, withdrawalReceivedEmail(w, order, s.config, getSeller(s.db)));
  await sendSafely(s, withdrawalForShopEmail(w, order, s.config));
}

/** Unpaid orders made no contract. Their personal data goes after 1 year (see the privacy page). */
export const FORGET_UNPAID_AFTER_DAYS = 365;

export function forgetOldUnpaidOrders(s: Services, now = new Date()): number {
  return forgetUnpaidOrdersBefore(s.db, new Date(now.getTime() - FORGET_UNPAID_AFTER_DAYS * 24 * 3600_000).toISOString());
}

/** An email that fails must not undo a payment. It is logged, and the order stays correct. */
async function sendSafely(s: Services, email: Parameters<Services['mailer']['send']>[0]): Promise<void> {
  try {
    await s.mailer.send(email);
  } catch (err) {
    console.error(`Email "${email.subject}" to ${email.to} failed:`, err);
  }
}
