import { randomBytes } from "node:crypto";
import { transaction, type Db } from "./db.ts";
import { quoteBasket, quoteProblems, type BasketItem } from "./store/basket.ts";

export type OrderStatus = "pending" | "paid" | "shipped" | "cancelled";

export type Customer = {
  name: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  postalCode: string;
  city: string;
  note: string;
};

export type OrderLine = {
  variantId: number | null;
  productName: string;
  sizeGrams: number | null;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
};

export type Order = Customer & {
  id: number;
  number: string;
  token: string;
  status: OrderStatus;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  currency: string;
  paymentProvider: string;
  paymentRef: string | null;
  paymentUrl: string | null;
  expiresAt: string | null;
  adminNote: string;
  createdAt: string;
  paidAt: string | null;
  shippedAt: string | null;
  /** The carrier's tracking number, or a link to follow the parcel. Empty when there is none. */
  tracking: string;
  cancelledAt: string | null;
  /** Set when we gave the money back (the order is then cancelled). */
  refundRef: string | null;
  refundedCents: number | null;
  refundedAt: string | null;
  /** Set when that refund failed later at the payment service. The customer does not have the money back. */
  refundFailedAt: string | null;
  lines: OrderLine[];
};

export function orderNumber(id: number): string {
  return `KB-${1000 + id}`;
}

// ---- Checking the checkout form ----

export type FieldErrors = Partial<Record<keyof Customer, string>>;

const LIMITS: Record<keyof Customer, number> = {
  name: 100,
  email: 200,
  phone: 30,
  addressLine1: 200,
  addressLine2: 200,
  postalCode: 20,
  city: 100,
  note: 1000,
};

export function checkCustomer(input: Customer): FieldErrors {
  const errors: FieldErrors = {};
  if (!input.name) errors.name = "Please give your name.";
  if (!input.email) errors.email = "Please give your email. We send the order confirmation there.";
  else if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(input.email)) errors.email = "This email does not look right.";
  if (input.phone && !/^[0-9 +()\-/.]+$/.test(input.phone)) errors.phone = "Use only digits, spaces and + ( ) -.";
  if (!input.addressLine1) errors.addressLine1 = "Please give your street and house number.";
  if (!input.postalCode) errors.postalCode = "Please give your postal code.";
  if (!input.city) errors.city = "Please give your town or city.";
  for (const key of Object.keys(LIMITS) as (keyof Customer)[]) {
    if (!errors[key] && input[key].length > LIMITS[key]) errors[key] = `Please keep this under ${LIMITS[key]} characters.`;
  }
  return errors;
}

// ---- Creating an order ----

/** The basket changed (stock, prices, hidden items) since the customer saw it. */
export class BasketChangedError extends Error {
  readonly changes: string[];
  constructor(changes: string[]) {
    super(changes.join(" "));
    this.changes = changes;
  }
}

/**
 * Create a pending order and take its items out of stock, all in one transaction.
 * The stock comes back if the order is cancelled or never paid.
 */
export function createOrder(
  db: Db,
  args: {
    items: BasketItem[];
    customer: Customer;
    currency: string;
    paymentProvider: string;
    now: Date;
    holdMinutes: number;
  },
): Order {
  const id = transaction(db, () => {
    const quote = quoteBasket(db, args.items);
    if (!quote.canOrder || quote.changes.length > 0) throw new BasketChangedError(quoteProblems(quote));

    for (const line of quote.lines) {
      const res = db
        .prepare("UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?")
        .run(line.quantity, line.variantId, line.quantity);
      if (res.changes !== 1) throw new BasketChangedError([`${line.name} just sold out.`]);
    }

    const c = args.customer;
    const now = args.now.toISOString();
    const expires = new Date(args.now.getTime() + args.holdMinutes * 60_000).toISOString();
    const orderId = Number(
      db
        .prepare(
          `INSERT INTO orders (token, status, customer_name, email, phone, address_line1, address_line2,
             postal_code, city, note, subtotal_cents, shipping_cents, total_cents, currency,
             payment_provider, expires_at, created_at)
           VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          randomBytes(24).toString("base64url"),
          c.name,
          c.email,
          c.phone,
          c.addressLine1,
          c.addressLine2,
          c.postalCode,
          c.city,
          c.note,
          quote.subtotalCents,
          quote.shippingCents,
          quote.totalCents,
          args.currency,
          args.paymentProvider,
          expires,
          now,
        ).lastInsertRowid,
    );
    const insertLine = db.prepare(
      `INSERT INTO order_lines (order_id, variant_id, product_name, size_grams, unit_price_cents, quantity, line_total_cents)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const l of quote.lines) {
      insertLine.run(orderId, l.variantId, l.productName, l.sizeGrams, l.unitPriceCents, l.quantity, l.lineTotalCents);
    }
    return orderId;
  });
  return getOrder(db, id)!;
}

export function attachPayment(db: Db, orderId: number, ref: string, url: string): void {
  db.prepare("UPDATE orders SET payment_ref = ?, payment_url = ? WHERE id = ?").run(ref, url, orderId);
}

// ---- Reading orders ----

type OrderRow = {
  id: number;
  token: string;
  status: OrderStatus;
  customer_name: string;
  email: string;
  phone: string;
  address_line1: string;
  address_line2: string;
  postal_code: string;
  city: string;
  note: string;
  subtotal_cents: number;
  shipping_cents: number;
  total_cents: number;
  currency: string;
  payment_provider: string;
  payment_ref: string | null;
  payment_url: string | null;
  expires_at: string | null;
  admin_note: string;
  created_at: string;
  paid_at: string | null;
  shipped_at: string | null;
  tracking: string;
  cancelled_at: string | null;
  refund_ref: string | null;
  refunded_cents: number | null;
  refunded_at: string | null;
  refund_failed_at: string | null;
};

type LineRow = {
  order_id: number;
  variant_id: number | null;
  product_name: string;
  size_grams: number | null;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
};

function toOrders(db: Db, rows: OrderRow[]): Order[] {
  if (rows.length === 0) return [];
  const lineRows = db
    .prepare(
      `SELECT * FROM order_lines WHERE order_id IN (${rows.map(() => "?").join(",")}) ORDER BY id`,
    )
    .all(...rows.map((r) => r.id)) as LineRow[];
  return rows.map((r) => ({
    id: r.id,
    number: orderNumber(r.id),
    token: r.token,
    status: r.status,
    name: r.customer_name,
    email: r.email,
    phone: r.phone,
    addressLine1: r.address_line1,
    addressLine2: r.address_line2,
    postalCode: r.postal_code,
    city: r.city,
    note: r.note,
    subtotalCents: r.subtotal_cents,
    shippingCents: r.shipping_cents,
    totalCents: r.total_cents,
    currency: r.currency,
    paymentProvider: r.payment_provider,
    paymentRef: r.payment_ref,
    paymentUrl: r.payment_url,
    expiresAt: r.expires_at,
    adminNote: r.admin_note,
    createdAt: r.created_at,
    paidAt: r.paid_at,
    shippedAt: r.shipped_at,
    tracking: r.tracking,
    cancelledAt: r.cancelled_at,
    refundRef: r.refund_ref,
    refundedCents: r.refunded_cents,
    refundedAt: r.refunded_at,
    refundFailedAt: r.refund_failed_at,
    lines: lineRows
      .filter((l) => l.order_id === r.id)
      .map((l) => ({
        variantId: l.variant_id,
        productName: l.product_name,
        sizeGrams: l.size_grams,
        unitPriceCents: l.unit_price_cents,
        quantity: l.quantity,
        lineTotalCents: l.line_total_cents,
      })),
  }));
}

export function getOrder(db: Db, id: number): Order | null {
  const row = db.prepare("SELECT * FROM orders WHERE id = ?").get(id) as OrderRow | undefined;
  return row ? toOrders(db, [row])[0]! : null;
}

export function getOrderByToken(db: Db, token: string): Order | null {
  const row = db.prepare("SELECT * FROM orders WHERE token = ?").get(token) as OrderRow | undefined;
  return row ? toOrders(db, [row])[0]! : null;
}

export function getOrderByPaymentRef(db: Db, ref: string): Order | null {
  const row = db.prepare("SELECT * FROM orders WHERE payment_ref = ?").get(ref) as OrderRow | undefined;
  return row ? toOrders(db, [row])[0]! : null;
}

export function getOrderByRefundRef(db: Db, ref: string): Order | null {
  const row = db.prepare("SELECT * FROM orders WHERE refund_ref = ?").get(ref) as OrderRow | undefined;
  return row ? toOrders(db, [row])[0]! : null;
}

/** Newest first. */
export function listOrders(db: Db, status: OrderStatus, limit = 200): Order[] {
  const order = status === "paid" ? "ASC" : "DESC"; // New orders: oldest first, so it ships first.
  const rows = db
    .prepare(`SELECT * FROM orders WHERE status = ? ORDER BY created_at ${order}, id ${order} LIMIT ?`)
    .all(status, limit) as OrderRow[];
  return toOrders(db, rows);
}

export function countOrders(db: Db): Record<OrderStatus, number> {
  const counts: Record<OrderStatus, number> = { pending: 0, paid: 0, shipped: 0, cancelled: 0 };
  for (const r of db.prepare("SELECT status, COUNT(*) AS n FROM orders GROUP BY status").all() as {
    status: OrderStatus;
    n: number;
  }[]) {
    counts[r.status] = r.n;
  }
  return counts;
}

/** Pending orders whose hold time is over. */
export function overdueOrders(db: Db, now: Date): Order[] {
  const rows = db
    .prepare("SELECT * FROM orders WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at < ?")
    .all(now.toISOString()) as OrderRow[];
  return toOrders(db, rows);
}

// ---- Changing the status ----

/**
 * The money arrived. Returns true if this call changed the order.
 * Safe to call twice: the second call does nothing.
 */
export function markPaid(db: Db, orderId: number, now: Date, onPaid?: (order: Order) => void): boolean {
  return transaction(db, () => {
    const order = getOrder(db, orderId);
    if (!order || order.status === "paid" || order.status === "shipped") return false;
    // We gave this money back on purpose. A late or repeated "paid" signal must not bring the order back.
    if (order.refundedAt !== null) return false;
    let note = order.adminNote;
    if (order.status === "cancelled") {
      // Rare: the payment came after we gave the stock back. Take it again, as far as we can.
      let short = false;
      for (const l of order.lines) {
        if (l.variantId === null) continue;
        const res = db
          .prepare("UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?")
          .run(l.quantity, l.variantId, l.quantity);
        if (res.changes !== 1) {
          short = true;
          db.prepare("UPDATE variants SET stock = 0 WHERE id = ?").run(l.variantId);
        }
      }
      note = [note, `Paid after the order had expired.${short ? " Some items were no longer in stock: check before you ship." : ""}`]
        .filter(Boolean)
        .join("\n");
    }
    db.prepare(
      "UPDATE orders SET status = 'paid', paid_at = ?, expires_at = NULL, cancelled_at = NULL, admin_note = ? WHERE id = ?",
    ).run(now.toISOString(), note, orderId);
    onPaid?.(getOrder(db, orderId)!);
    return true;
  });
}

/** The customer finished, but a slow payment is still on its way. Keep the stock until it arrives. */
export function markProcessing(db: Db, orderId: number): void {
  db.prepare("UPDATE orders SET expires_at = NULL WHERE id = ? AND status = 'pending'").run(orderId);
}

/** Cancel an unpaid order and give its stock back. Returns true if this call changed the order. */
export function cancelOrder(db: Db, orderId: number, now: Date): boolean {
  return transaction(db, () => {
    const order = getOrder(db, orderId);
    if (!order || order.status !== "pending") return false;
    for (const l of order.lines) {
      if (l.variantId !== null) db.prepare("UPDATE variants SET stock = stock + ? WHERE id = ?").run(l.quantity, l.variantId);
    }
    db.prepare("UPDATE orders SET status = 'cancelled', cancelled_at = ?, expires_at = NULL WHERE id = ?").run(
      now.toISOString(),
      orderId,
    );
    return true;
  });
}

/** A refund that the payment service accepted. */
export type RefundRecord = { ref: string; amountCents: number; note?: string };

/**
 * Cancel a paid order after its money went back, and give its stock back.
 * Returns true if this call changed the order. If the order is no longer
 * waiting to ship, nothing changes, but a new refund is written into the
 * order's note, so that a person sees it.
 */
export function cancelPaidOrder(db: Db, orderId: number, now: Date, refund: RefundRecord): boolean {
  return transaction(db, () => {
    const order = getOrder(db, orderId);
    if (!order) return false;
    if (order.status !== "paid") {
      if (order.refundRef !== refund.ref) {
        addAdminNote(db, orderId, `Refund ${refund.ref} went out, but the order was already ${order.status}. Check it.`);
      }
      return false;
    }
    for (const l of order.lines) {
      if (l.variantId !== null) db.prepare("UPDATE variants SET stock = stock + ? WHERE id = ?").run(l.quantity, l.variantId);
    }
    const at = now.toISOString();
    db.prepare(
      `UPDATE orders SET status = 'cancelled', cancelled_at = ?, refund_ref = ?, refunded_cents = ?, refunded_at = ?
       WHERE id = ?`,
    ).run(at, refund.ref, refund.amountCents, at, orderId);
    if (refund.note) addAdminNote(db, orderId, refund.note);
    return true;
  });
}

/**
 * The payment service accepted a refund for this order, but the refund failed
 * later. The order stays cancelled and gets a note that names the refund. If it
 * is the order's own refund, the order is marked, so that nobody thinks the
 * money went back. Returns true if this call changed the order. Safe to call
 * twice: the same refund is noted once. onNoted runs in the same transaction.
 */
export function markRefundFailed(
  db: Db,
  orderId: number,
  now: Date,
  refund: { ref: string; why: string },
  onNoted?: (order: Order) => void,
): boolean {
  return transaction(db, () => {
    const order = getOrder(db, orderId);
    if (!order) return false;
    const marker = `Refund ${refund.ref} failed`;
    if (order.adminNote.includes(marker)) return false;
    if (order.refundRef === refund.ref) {
      db.prepare("UPDATE orders SET refund_failed_at = ? WHERE id = ?").run(now.toISOString(), orderId);
    }
    addAdminNote(db, orderId, `${marker}: ${refund.why}`);
    onNoted?.(getOrder(db, orderId)!);
    return true;
  });
}

// ---- Tracking: what the carrier gives us to follow the parcel ----

export const TRACKING_MAX_LENGTH = 300;

/** The tracking text from the back office, on one line. */
export function cleanTracking(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** What is wrong with a cleaned tracking text, or null. */
export function trackingError(tracking: string): string | null {
  return tracking.length > TRACKING_MAX_LENGTH
    ? `The tracking number or link is too long. It can have at most ${TRACKING_MAX_LENGTH} characters.`
    : null;
}

/** The tracking text, if it is a web link. Null for a tracking number. */
export function trackingLink(tracking: string): string | null {
  return /^https?:\/\/\S+$/i.test(tracking) && URL.canParse(tracking) ? tracking : null;
}

/**
 * The order left the shop. Returns true if this call changed the order.
 * onShipped runs in the same transaction, so an email queued there is
 * saved together with the new status, or not at all.
 */
export function markShipped(
  db: Db,
  orderId: number,
  shipment: { now: Date; tracking?: string },
  onShipped?: (order: Order) => void,
): boolean {
  return transaction(db, () => {
    const res = db
      .prepare("UPDATE orders SET status = 'shipped', shipped_at = ?, tracking = ? WHERE id = ? AND status = 'paid'")
      .run(shipment.now.toISOString(), shipment.tracking ?? "", orderId);
    if (res.changes !== 1) return false;
    onShipped?.(getOrder(db, orderId)!);
    return true;
  });
}

/** What changeTracking did. */
export type TrackingChange = "changed" | "unchanged" | "not-shipped";

/**
 * Add, change or remove the tracking of an order that already shipped, for
 * example to fix a typo. An empty text removes it. onChanged runs in the same
 * transaction, and only when the text changed. It gets the tracking from
 * before, which is empty when there was none.
 */
export function changeTracking(
  db: Db,
  orderId: number,
  tracking: string,
  onChanged?: (order: Order, before: string) => void,
): TrackingChange {
  return transaction(db, () => {
    const row = db.prepare("SELECT status, tracking FROM orders WHERE id = ?").get(orderId) as
      | { status: OrderStatus; tracking: string }
      | undefined;
    if (row?.status !== "shipped") return "not-shipped";
    if (row.tracking === tracking) return "unchanged";
    db.prepare("UPDATE orders SET tracking = ? WHERE id = ?").run(tracking, orderId);
    onChanged?.(getOrder(db, orderId)!, row.tracking);
    return "changed";
  });
}

export function addAdminNote(db: Db, orderId: number, text: string): void {
  db.prepare("UPDATE orders SET admin_note = TRIM(admin_note || char(10) || ?) WHERE id = ?").run(text, orderId);
}
