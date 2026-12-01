// Orders: checkout, payment, shipping.
//
// Life of an order:
//   checkout  -> pending    stock is taken (reserved) at once, so two people
//                           cannot buy the last packet
//   paid      -> paid       confirmation to the customer, alert to the shop
//   no payment-> cancelled  the reserved stock goes back
//   we ship   -> shipped    "on its way" email to the customer
//   we refund -> cancelled  only a paid order that is not shipped yet: the
//                           whole payment and the stock go back, refunded_at
//                           is set, "cancelled" email to the customer

import crypto from 'node:crypto';
import { type Basket, priceBasket } from './basket.ts';
import { now } from './db.ts';
import { confirmationEmail, newOrderAlert, refundedEmail, shippedEmail } from './emails.ts';
import { enqueueEmail } from './mail.ts';
import type { Shop } from './shop.ts';

export type OrderStatus = 'pending' | 'paid' | 'shipped' | 'cancelled';

export interface Order {
  id: number;
  token: string;
  status: OrderStatus;
  name: string;
  email: string;
  phone: string;
  address1: string;
  address2: string;
  city: string;
  postcode: string;
  country: string;
  note: string;
  currency: string;
  subtotal: number;
  shipping: number;
  total: number;
  payment_provider: string;
  payment_ref: string | null;
  tracking: string;
  problem: string;
  created_at: string;
  paid_at: string | null;
  shipped_at: string | null;
  cancelled_at: string | null;
  refunded_at: string | null;
  refund_ref: string | null;
}

export interface OrderItem {
  id: number;
  order_id: number;
  variant_id: number | null;
  product_name: string;
  size_grams: number;
  unit_price: number;
  quantity: number;
}

export interface Customer {
  name: string;
  email: string;
  phone: string;
  address1: string;
  address2: string;
  city: string;
  postcode: string;
  note: string;
}

/** The basket changed since the customer saw it (stock, hidden product). */
export class BasketChanged extends Error {
  readonly changes: string[];
  constructor(changes: string[]) {
    super(changes.join(' '));
    this.changes = changes;
  }
}

const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/;

/** Checks the checkout form. Returns a map of field -> problem. Empty map: all good. */
export function validateCustomer(c: Customer): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!c.name) errors.name = 'Please write your name.';
  if (!EMAIL_RE.test(c.email)) errors.email = 'Please write a valid email address. We send the confirmation there.';
  if (!c.address1) errors.address1 = 'Please write the street and house number.';
  if (!c.city) errors.city = 'Please write the town or city.';
  if (!c.postcode) errors.postcode = 'Please write the postcode.';
  return errors;
}

export function orderById(shop: Shop, id: number): Order | undefined {
  return shop.db.get<Order>('SELECT * FROM orders WHERE id = ?', id);
}

export function orderByToken(shop: Shop, token: string): Order | undefined {
  return shop.db.get<Order>('SELECT * FROM orders WHERE token = ?', token);
}

export function orderByPaymentRef(shop: Shop, ref: string): Order | undefined {
  return shop.db.get<Order>('SELECT * FROM orders WHERE payment_ref = ?', ref);
}

export function orderItems(shop: Shop, orderId: number): OrderItem[] {
  return shop.db.all<OrderItem>('SELECT * FROM order_items WHERE order_id = ? ORDER BY id', orderId);
}

export function listOrders(shop: Shop, status: OrderStatus, limit = 200): Order[] {
  // Oldest first for work still to do; newest first for history.
  const order = status === 'paid' ? 'ASC' : 'DESC';
  return shop.db.all<Order>(`SELECT * FROM orders WHERE status = ? ORDER BY created_at ${order} LIMIT ?`, status, limit);
}

export function orderCounts(shop: Shop): Record<OrderStatus, number> {
  const counts: Record<OrderStatus, number> = { pending: 0, paid: 0, shipped: 0, cancelled: 0 };
  for (const r of shop.db.all<{ status: OrderStatus; n: number }>('SELECT status, COUNT(*) AS n FROM orders GROUP BY status')) {
    counts[r.status] = r.n;
  }
  return counts;
}

/** Creates a pending order and takes the stock. Throws BasketChanged if the basket is not right any more. */
export function placeOrder(shop: Shop, basket: Basket, customer: Customer): Order {
  const { db, config } = shop;
  return db.tx(() => {
    const priced = priceBasket(db, basket);
    if (priced.changes.length) throw new BasketChanged(priced.changes);
    if (!priced.lines.length) throw new BasketChanged(['Your basket is empty.']);

    for (const line of priced.lines) {
      const r = db.run('UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?', line.quantity, line.variantId, line.quantity);
      if (r.changes !== 1) throw new BasketChanged([`${line.productName} just sold out.`]);
    }

    const { id } = db.run(
      `INSERT INTO orders (token, status, name, email, phone, address1, address2, city, postcode, country, note,
         currency, subtotal, shipping, total, payment_provider, created_at)
       VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomBytes(18).toString('base64url'),
      customer.name,
      customer.email,
      customer.phone,
      customer.address1,
      customer.address2,
      customer.city,
      customer.postcode,
      config.country,
      customer.note,
      config.currency,
      priced.subtotal,
      priced.shipping,
      priced.total,
      shop.payments.name,
      now(),
    );
    for (const line of priced.lines) {
      db.run(
        `INSERT INTO order_items (order_id, variant_id, product_name, size_grams, unit_price, quantity)
         VALUES (?, ?, ?, ?, ?, ?)`,
        id,
        line.variantId,
        line.productName,
        line.sizeGrams,
        line.unitPrice,
        line.quantity,
      );
    }
    return orderById(shop, id)!;
  });
}

export function setPaymentRef(shop: Shop, orderId: number, ref: string): void {
  shop.db.run('UPDATE orders SET payment_ref = ? WHERE id = ?', ref, orderId);
}

function queueOrderEmail(shop: Shop, order: Order, kind: 'confirmation' | 'alert' | 'shipped' | 'refunded'): void {
  const items = orderItems(shop, order.id);
  const make = { confirmation: confirmationEmail, alert: newOrderAlert, shipped: shippedEmail, refunded: refundedEmail }[kind];
  const { subject, body } = make(order, items, shop.fmt, shop.config);
  const to = kind === 'alert' ? shop.config.shopEmail : order.email;
  enqueueEmail(shop.db, { orderId: order.id, kind, to, subject, body });
}

/** The money arrived. Safe to call more than once. Returns true if the order changed. */
export function markPaid(shop: Shop, orderId: number): boolean {
  const changed = shop.db.tx(() => {
    const order = orderById(shop, orderId);
    // A refunded order was paid before. Stripe can send the same "paid" event again.
    if (!order || order.status === 'paid' || order.status === 'shipped' || order.refunded_at) return false;
    if (order.status === 'cancelled') {
      // Rare: the payment came after we gave the stock back. Take it again,
      // even below zero, and tell the shop to check the shelf.
      for (const item of orderItems(shop, orderId)) {
        if (item.variant_id) shop.db.run('UPDATE variants SET stock = stock - ? WHERE id = ?', item.quantity, item.variant_id);
      }
      shop.db.run(
        `UPDATE orders SET problem = ? WHERE id = ?`,
        'The payment arrived after the order was cancelled. Check that you have these items; the stock can be below zero now.',
        orderId,
      );
    }
    shop.db.run(`UPDATE orders SET status = 'paid', paid_at = ?, cancelled_at = NULL WHERE id = ?`, now(), orderId);
    const paid = orderById(shop, orderId)!;
    queueOrderEmail(shop, paid, 'confirmation');
    queueOrderEmail(shop, paid, 'alert');
    return true;
  });
  if (changed) void shop.mailer.kick();
  return changed;
}

/** The payment did not happen. Gives the stock back. Returns true if the order changed. */
export function cancelOrder(shop: Shop, orderId: number): boolean {
  return shop.db.tx(() => {
    const r = shop.db.run(`UPDATE orders SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status = 'pending'`, now(), orderId);
    if (r.changes !== 1) return false;
    for (const item of orderItems(shop, orderId)) {
      if (item.variant_id) shop.db.run('UPDATE variants SET stock = stock + ? WHERE id = ?', item.quantity, item.variant_id);
    }
    return true;
  });
}

export function markShipped(shop: Shop, orderId: number, tracking: string): boolean {
  if (refundsRunning(shop).has(orderId)) return false;
  const changed = shop.db.tx(() => {
    const r = shop.db.run(
      `UPDATE orders SET status = 'shipped', shipped_at = ?, tracking = ? WHERE id = ? AND status = 'paid'`,
      now(),
      tracking,
      orderId,
    );
    if (r.changes !== 1) return false;
    queueOrderEmail(shop, orderById(shop, orderId)!, 'shipped');
    return true;
  });
  if (changed) void shop.mailer.kick();
  return changed;
}

// The orders whose refund runs now. One process runs the store, so this is
// enough to stop a double click, or a "mark as shipped" while the refund runs.
const running = new WeakMap<Shop, Set<number>>();
function refundsRunning(shop: Shop): Set<number> {
  let ids = running.get(shop);
  if (!ids) running.set(shop, (ids = new Set()));
  return ids;
}

/** We cancel a paid order that we did not ship: the whole payment goes back
 *  to the customer, the stock goes back, and the customer gets an email.
 *  Returns false if the order is not paid (any more), or its refund runs
 *  already. Throws if the payment provider refuses; then nothing changed. */
export async function refundOrder(shop: Shop, orderId: number): Promise<boolean> {
  const order = orderById(shop, orderId);
  const busy = refundsRunning(shop);
  if (!order || order.status !== 'paid' || busy.has(orderId)) return false;
  if (!order.payment_ref) throw new Error('This order has no payment to refund.');
  if (order.payment_provider !== shop.payments.name) {
    throw new Error(`This order was paid with ${order.payment_provider} payments, but the store now runs ${shop.payments.name} payments.`);
  }
  busy.add(orderId);
  try {
    const refundRef = await shop.payments.refund(order.payment_ref, order.total, `refund-${order.token}`);
    const changed = shop.db.tx(() => {
      const at = now();
      const r = shop.db.run(
        `UPDATE orders SET status = 'cancelled', cancelled_at = ?, refunded_at = ?, refund_ref = ? WHERE id = ? AND status = 'paid'`,
        at,
        at,
        refundRef,
        orderId,
      );
      if (r.changes !== 1) {
        // Should not happen. If it does, the money went back all the same: write it down.
        shop.db.run(
          'UPDATE orders SET refunded_at = ?, refund_ref = ?, problem = ? WHERE id = ?',
          at,
          refundRef,
          'We refunded this order, but its status changed at the same time. Check it.',
          orderId,
        );
        return false;
      }
      for (const item of orderItems(shop, orderId)) {
        if (item.variant_id) shop.db.run('UPDATE variants SET stock = stock + ? WHERE id = ?', item.quantity, item.variant_id);
      }
      queueOrderEmail(shop, orderById(shop, orderId)!, 'refunded');
      return true;
    });
    if (changed) void shop.mailer.kick();
    return changed;
  } finally {
    busy.delete(orderId);
  }
}

/** Asks the payment provider about a pending order and updates the order. */
export async function syncPayment(shop: Shop, order: Order): Promise<void> {
  if (order.status !== 'pending' || !order.payment_ref) return;
  const state = await shop.payments.check(order.payment_ref);
  if (state === 'paid') markPaid(shop, order.id);
  else if (state === 'expired') cancelOrder(shop, order.id);
}

/** The customer left the payment page. Close the payment and give the stock back. */
export async function abandonPayment(shop: Shop, order: Order): Promise<'cancelled' | 'paid' | 'pending'> {
  if (order.status !== 'pending') return order.status === 'cancelled' ? 'cancelled' : 'paid';
  if (order.payment_ref) {
    const r = await shop.payments.cancel(order.payment_ref);
    if (r === 'paid') {
      markPaid(shop, order.id);
      return 'paid';
    }
    if (r === 'processing') return 'pending';
  }
  cancelOrder(shop, order.id);
  return 'cancelled';
}

/** Pending orders older than the payment window: find out what happened to them. */
export async function sweepPendingOrders(shop: Shop, olderThanMin = 35): Promise<void> {
  const before = new Date(Date.now() - olderThanMin * 60_000).toISOString();
  const stale = shop.db.all<Order>(`SELECT * FROM orders WHERE status = 'pending' AND created_at < ?`, before);
  for (const order of stale) {
    try {
      if (!order.payment_ref) {
        cancelOrder(shop, order.id);
        continue;
      }
      const state = await shop.payments.check(order.payment_ref);
      if (state === 'paid') markPaid(shop, order.id);
      else if (state === 'expired') cancelOrder(shop, order.id);
      else if (state === 'open') await abandonPayment(shop, order);
    } catch (err) {
      console.error(`could not check payment of order ${order.id}:`, err instanceof Error ? err.message : err);
    }
  }
}
