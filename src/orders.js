import { randomBytes } from 'node:crypto';
import { getSetting } from './db.js';

export const DEFAULT_SHIPPING_CENTS = 490;
export const PENDING_MINUTES = 60;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function priceBasket(db, basket) {
  if (!basket?.length) throw new Error('the basket is empty');
  const q = db.prepare(`SELECT v.id, v.label, v.price_cents, v.stock, p.name, p.hidden
                        FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`);
  const wanted = new Map();
  for (const { variantId, qty } of basket) {
    if (!Number.isInteger(qty) || qty < 1) throw new Error('quantity must be at least 1');
    wanted.set(variantId, (wanted.get(variantId) ?? 0) + qty);
  }
  const lines = [];
  for (const [variantId, qty] of wanted) {
    const v = q.get(variantId);
    if (!v || v.hidden) throw new Error('that item is no longer available');
    if (v.stock < qty) throw new Error(`not enough stock for ${v.name}${v.label ? ' ' + v.label : ''}`);
    lines.push({ variantId, name: v.name, label: v.label, unitCents: v.price_cents, qty, lineCents: v.price_cents * qty });
  }
  const subtotalCents = lines.reduce((s, l) => s + l.lineCents, 0);
  const shippingCents = Number(getSetting(db, 'shipping_cents', DEFAULT_SHIPPING_CENTS));
  return { lines, subtotalCents, shippingCents, totalCents: subtotalCents + shippingCents };
}

function cleanCustomer(c) {
  const out = {};
  for (const k of ['name', 'email', 'address', 'city', 'postcode']) {
    out[k] = String(c?.[k] ?? '').trim();
    if (!out[k]) throw new Error(`${k} is required`);
  }
  if (!EMAIL.test(out.email)) throw new Error('email does not look right');
  return out;
}

export function createOrder(db, basket, customer, now = new Date()) {
  const c = cleanCustomer(customer);
  db.exec('BEGIN IMMEDIATE');
  try {
    const priced = priceBasket(db, basket);
    const token = randomBytes(16).toString('hex');
    const { lastInsertRowid: id } = db.prepare(
      `INSERT INTO orders (token, name, email, address, city, postcode, subtotal_cents, shipping_cents, total_cents, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(token, c.name, c.email, c.address, c.city, c.postcode, priced.subtotalCents, priced.shippingCents, priced.totalCents, now.toISOString());
    const ins = db.prepare('INSERT INTO order_items (order_id, variant_id, name, label, unit_cents, qty) VALUES (?, ?, ?, ?, ?, ?)');
    const take = db.prepare('UPDATE variants SET stock = stock - ? WHERE id = ?');
    for (const l of priced.lines) { ins.run(id, l.variantId, l.name, l.label, l.unitCents, l.qty); take.run(l.qty, l.variantId); }
    db.exec('COMMIT');
    return getById(db, Number(id));
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function shape(db, r) {
  if (!r) return undefined;
  const items = db.prepare('SELECT variant_id, name, label, unit_cents, qty FROM order_items WHERE order_id = ? ORDER BY id').all(r.id)
    .map(i => ({ variantId: i.variant_id, name: i.name, label: i.label, unitCents: i.unit_cents, qty: i.qty }));
  return {
    id: r.id, token: r.token, status: r.status, name: r.name, email: r.email, address: r.address, city: r.city,
    postcode: r.postcode, subtotalCents: r.subtotal_cents, shippingCents: r.shipping_cents, totalCents: r.total_cents,
    paymentRef: r.payment_ref, createdAt: r.created_at, paidAt: r.paid_at, shippedAt: r.shipped_at, items,
  };
}

export const getById = (db, id) => shape(db, db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
export const getByToken = (db, token) => shape(db, db.prepare('SELECT * FROM orders WHERE token = ?').get(token));
export const listByStatus = (db, status) =>
  db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC').all(status).map(r => shape(db, r));

export function markPaid(db, token, paymentRef, now = new Date()) {
  const r = db.prepare("UPDATE orders SET status='paid', payment_ref=?, paid_at=? WHERE token=? AND status='pending'")
    .run(paymentRef ?? null, now.toISOString(), token);
  return r.changes === 1;
}

export function cancelPending(db, token) {
  const o = getByToken(db, token);
  if (!o || o.status !== 'pending') return false;
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE orders SET status='cancelled' WHERE id=?").run(o.id);
    const give = db.prepare('UPDATE variants SET stock = stock + ? WHERE id = ?');
    for (const i of o.items) give.run(i.qty, i.variantId);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return true;
}

export function expirePending(db, now = new Date()) {
  const cutoff = new Date(now.getTime() - PENDING_MINUTES * 60000).toISOString();
  const old = db.prepare("SELECT token FROM orders WHERE status='pending' AND created_at < ?").all(cutoff);
  return old.filter(o => cancelPending(db, o.token)).length;
}

export function markShipped(db, id, now = new Date()) {
  const r = db.prepare("UPDATE orders SET status='shipped', shipped_at=? WHERE id=? AND status='paid'").run(now.toISOString(), id);
  if (r.changes !== 1) throw new Error('only a paid order can be shipped');
}
