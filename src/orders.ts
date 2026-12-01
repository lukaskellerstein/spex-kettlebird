import crypto from 'node:crypto';
import { getVariants } from './catalog.ts';
import { tx, nowIso, type Db } from './db.ts';
import { itemLabel } from './format.ts';
import { shippingFor, type ShippingRule } from './shipping.ts';

export type OrderStatus = 'pending_payment' | 'paid' | 'shipped' | 'cancelled';

export const ORDER_STATUSES: OrderStatus[] = ['paid', 'pending_payment', 'shipped', 'cancelled'];

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'Čeká na platbu',
  paid: 'K odeslání',
  shipped: 'Odesláno',
  cancelled: 'Zrušeno',
};

export type Customer = {
  name: string;
  email: string;
  street: string;
  city: string;
  postalCode: string;
};

export type Order = {
  id: number;
  number: string;
  publicToken: string;
  status: OrderStatus;
  customer: Customer;
  itemsTotal: number;
  shipping: number;
  total: number;
  currency: string;
  paymentProvider: string;
  paymentId: string | null;
  paymentUrl: string | null;
  attention: string | null;
  cancelReason: string | null;
  /** Version of the terms that the customer accepted at checkout. Null for orders before terms existed. */
  termsVersion: string | null;
  createdAt: string;
  paidAt: string | null;
  shippedAt: string | null;
  shippedBy: string | null;
  cancelledAt: string | null;
};

export type OrderItem = {
  id: number;
  variantId: number;
  productName: string;
  sizeGrams: number | null;
  unitPrice: number;
  quantity: number;
};

type OrderRow = {
  id: number;
  public_token: string;
  status: OrderStatus;
  customer_name: string;
  email: string;
  street: string;
  city: string;
  postal_code: string;
  items_total: number;
  shipping: number;
  total: number;
  currency: string;
  payment_provider: string;
  payment_id: string | null;
  payment_url: string | null;
  attention: string | null;
  cancel_reason: string | null;
  terms_version: string | null;
  created_at: string;
  paid_at: string | null;
  shipped_at: string | null;
  shipped_by_name: string | null;
  cancelled_at: string | null;
};

type ItemRow = {
  id: number;
  variant_id: number;
  product_name: string;
  size_grams: number | null;
  unit_price: number;
  quantity: number;
};

/** The order number that people see and say on the phone: 42 → "KB-00042". */
export function orderNumber(id: number): string {
  return `KB-${String(id).padStart(5, '0')}`;
}

function toOrder(r: OrderRow): Order {
  return {
    id: r.id,
    number: orderNumber(r.id),
    publicToken: r.public_token,
    status: r.status,
    customer: {
      name: r.customer_name,
      email: r.email,
      street: r.street,
      city: r.city,
      postalCode: r.postal_code,
    },
    itemsTotal: r.items_total,
    shipping: r.shipping,
    total: r.total,
    currency: r.currency,
    paymentProvider: r.payment_provider,
    paymentId: r.payment_id,
    paymentUrl: r.payment_url,
    attention: r.attention,
    cancelReason: r.cancel_reason,
    termsVersion: r.terms_version,
    createdAt: r.created_at,
    paidAt: r.paid_at,
    shippedAt: r.shipped_at,
    shippedBy: r.shipped_by_name,
    cancelledAt: r.cancelled_at,
  };
}

const SELECT_ORDER = `
  SELECT o.*, a.name AS shipped_by_name
  FROM orders o LEFT JOIN admins a ON a.id = o.shipped_by`;

export function getOrder(db: Db, id: number): Order | null {
  const row = db.prepare(`${SELECT_ORDER} WHERE o.id = ?`).get(id) as OrderRow | undefined;
  return row ? toOrder(row) : null;
}

export function getOrderByToken(db: Db, token: string): Order | null {
  const row = db.prepare(`${SELECT_ORDER} WHERE o.public_token = ?`).get(token) as OrderRow | undefined;
  return row ? toOrder(row) : null;
}

export function getOrderByPayment(db: Db, provider: string, paymentId: string): Order | null {
  const row = db
    .prepare(`${SELECT_ORDER} WHERE o.payment_provider = ? AND o.payment_id = ?`)
    .get(provider, paymentId) as OrderRow | undefined;
  return row ? toOrder(row) : null;
}

export function listOrders(db: Db, status: OrderStatus | null): Order[] {
  const rows = (
    status
      ? db.prepare(`${SELECT_ORDER} WHERE o.status = ? ORDER BY o.id ${status === 'paid' ? 'ASC' : 'DESC'}`).all(status)
      : db.prepare(`${SELECT_ORDER} ORDER BY o.id DESC`).all()
  ) as OrderRow[];
  return rows.map(toOrder);
}

export function countOrdersByStatus(db: Db): Record<OrderStatus, number> {
  const counts: Record<OrderStatus, number> = { pending_payment: 0, paid: 0, shipped: 0, cancelled: 0 };
  const rows = db.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all() as {
    status: OrderStatus;
    n: number;
  }[];
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}

export function getOrderItems(db: Db, orderId: number): OrderItem[] {
  const rows = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(orderId) as ItemRow[];
  return rows.map((r) => ({
    id: r.id,
    variantId: r.variant_id,
    productName: r.product_name,
    sizeGrams: r.size_grams,
    unitPrice: r.unit_price,
    quantity: r.quantity,
  }));
}

export function pendingOrdersCreatedBefore(db: Db, isoTime: string): Order[] {
  const rows = db
    .prepare(`${SELECT_ORDER} WHERE o.status = 'pending_payment' AND o.created_at < ? ORDER BY o.id`)
    .all(isoTime) as OrderRow[];
  return rows.map(toOrder);
}

export type OrderLine = { variantId: number; quantity: number };

export type PlaceOrderInput = {
  lines: OrderLine[];
  customer: Customer;
  /** The order's shipping comes from this rule and the goods total at current prices. */
  shipping: ShippingRule;
  paymentProvider: string;
  /** Random id of the checkout form, or null. A second submit of the same form returns the first order. */
  checkoutId: string | null;
  /** The total that the checkout page showed, or null. If prices changed since, the order is refused. */
  expectedTotal: number | null;
  /** Version of the terms that the customer accepted. */
  termsVersion: string;
};

export type PlaceOrderResult =
  | { ok: true; order: Order; duplicate: boolean }
  | { ok: false; problems: string[] };

export const PRICE_CHANGED =
  'Ceny nebo obsah košíku se mezitím změnily. Zkontrolujte prosím novou částku a objednejte znovu.';

export function getOrderByCheckoutId(db: Db, checkoutId: string): Order | null {
  const row = db.prepare(`${SELECT_ORDER} WHERE o.checkout_id = ?`).get(checkoutId) as OrderRow | undefined;
  return row ? toOrder(row) : null;
}

/**
 * Creates an order that waits for payment. In the same transaction it takes
 * the items out of stock, so two customers cannot buy the last piece twice.
 * If the payment fails or never comes, cancelOrder() puts the stock back.
 */
export function placeOrder(db: Db, input: PlaceOrderInput): PlaceOrderResult {
  const { lines, customer, paymentProvider, checkoutId, expectedTotal, termsVersion } = input;
  return tx(db, () => {
    if (checkoutId) {
      const first = getOrderByCheckoutId(db, checkoutId);
      if (first) return { ok: true, order: first, duplicate: true };
    }
    if (lines.length === 0) return { ok: false, problems: ['Košík je prázdný.'] };
    const variants = getVariants(
      db,
      lines.map((l) => l.variantId),
    );
    const problems: string[] = [];
    for (const line of lines) {
      const v = variants.get(line.variantId);
      if (!v || !v.active || !v.product.visible) {
        problems.push('Jedno zboží v košíku už neprodáváme. Odeberte ho prosím.');
      } else if (v.stock < line.quantity) {
        const label = itemLabel(v.product.name, v.sizeGrams);
        problems.push(
          v.stock === 0 ? `${label}: je vyprodáno.` : `${label}: skladem je jen ${v.stock} ks.`,
        );
      }
    }
    if (problems.length) return { ok: false, problems };

    let itemsTotal = 0;
    for (const line of lines) itemsTotal += variants.get(line.variantId)!.price * line.quantity;
    const shipping = shippingFor(itemsTotal, input.shipping);
    if (expectedTotal !== null && itemsTotal + shipping !== expectedTotal) return { ok: false, problems: [PRICE_CHANGED] };

    const now = nowIso();
    const r = db
      .prepare(
        `INSERT INTO orders (public_token, checkout_id, status, customer_name, email, street, city, postal_code,
                             items_total, shipping, total, currency, payment_provider, terms_version, created_at)
         VALUES (?, ?, 'pending_payment', ?, ?, ?, ?, ?, ?, ?, ?, 'CZK', ?, ?, ?)`,
      )
      .run(
        crypto.randomBytes(18).toString('base64url'),
        checkoutId,
        customer.name,
        customer.email,
        customer.street,
        customer.city,
        customer.postalCode,
        itemsTotal,
        shipping,
        itemsTotal + shipping,
        paymentProvider,
        termsVersion,
        now,
      );
    const orderId = Number(r.lastInsertRowid);

    const takeStock = db.prepare('UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?');
    const addItem = db.prepare(
      `INSERT INTO order_items (order_id, variant_id, product_name, size_grams, unit_price, quantity)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const line of lines) {
      const v = variants.get(line.variantId)!;
      if (takeStock.run(line.quantity, v.id, line.quantity).changes !== 1) throw new Error('Stock changed during order');
      addItem.run(orderId, v.id, v.product.name, v.sizeGrams, v.price, line.quantity);
    }
    return { ok: true, order: getOrder(db, orderId)!, duplicate: false };
  });
}

export function setPayment(db: Db, orderId: number, paymentId: string, paymentUrl: string): void {
  db.prepare('UPDATE orders SET payment_id = ?, payment_url = ? WHERE id = ?').run(paymentId, paymentUrl, orderId);
}

/**
 * Marks an order as paid. Returns true only for the call that made the change,
 * so the confirmation email goes out once, even if the return page and the
 * provider notification arrive at the same time.
 *
 * Rare case: the money arrives after the order was cancelled (for example the
 * customer paid after the time limit). Then the order becomes paid again, the
 * stock is taken again, and the order gets a note for the owners.
 */
export function markPaid(db: Db, orderId: number): boolean {
  return tx(db, () => {
    const order = getOrder(db, orderId);
    if (!order) return false;
    const now = nowIso();
    if (order.status === 'pending_payment') {
      db.prepare(`UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ?`).run(now, orderId);
      return true;
    }
    if (order.status !== 'cancelled') return false;

    const short: string[] = [];
    for (const item of getOrderItems(db, orderId)) {
      const v = db.prepare('SELECT stock FROM variants WHERE id = ?').get(item.variantId) as { stock: number };
      if (v.stock < item.quantity) short.push(`${itemLabel(item.productName, item.sizeGrams)} (chybí ${item.quantity - v.stock} ks)`);
      db.prepare('UPDATE variants SET stock = MAX(stock - ?, 0) WHERE id = ?').run(item.quantity, item.variantId);
    }
    const note =
      'Platba přišla až po zrušení objednávky. ' +
      (short.length ? `Na skladě nebylo dost zboží: ${short.join(', ')}.` : 'Zboží jsme znovu odečetli ze skladu.');
    db.prepare(
      `UPDATE orders SET status = 'paid', paid_at = ?, cancelled_at = NULL, cancel_reason = NULL, attention = ? WHERE id = ?`,
    ).run(now, note, orderId);
    return true;
  });
}

/** Cancels an order that still waits for payment, and puts its items back in stock. */
export function cancelOrder(db: Db, orderId: number, reason: string): boolean {
  return tx(db, () => {
    const r = db
      .prepare(
        `UPDATE orders SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?
         WHERE id = ? AND status = 'pending_payment'`,
      )
      .run(nowIso(), reason, orderId);
    if (r.changes !== 1) return false;
    const giveBack = db.prepare('UPDATE variants SET stock = stock + ? WHERE id = ?');
    for (const item of getOrderItems(db, orderId)) giveBack.run(item.quantity, item.variantId);
    return true;
  });
}

export function markShipped(db: Db, orderId: number, adminId: number): boolean {
  const r = db
    .prepare(`UPDATE orders SET status = 'shipped', shipped_at = ?, shipped_by = ? WHERE id = ? AND status = 'paid'`)
    .run(nowIso(), adminId, orderId);
  return r.changes === 1;
}

/**
 * Clears the customer's personal data from orders that were never paid and
 * were created before the given time. No contract came from them, so there
 * is no reason to keep the data. The privacy page promises this (1 year).
 * Returns how many orders it cleared.
 */
export function forgetUnpaidOrdersBefore(db: Db, isoTime: string): number {
  return Number(
    db
      .prepare(
        `UPDATE orders SET customer_name = '', email = '', street = '', city = '', postal_code = ''
         WHERE status = 'cancelled' AND paid_at IS NULL AND created_at < ? AND email != ''`,
      )
      .run(isoTime).changes,
  );
}
