import crypto from 'node:crypto';
import { all, get, run, tx } from './db.js';
import { config } from './config.js';
import { money } from './web.js';
import { sizeLabel, shipping } from './store.js';
import { sendMail } from './mail.js';

const PENDING_MINUTES = 60;

/** Put stock back for pending orders that were never paid. */
export function releaseExpired() {
  const old = all(`SELECT id FROM orders WHERE status = 'pending' AND created_at < datetime('now', ?)`, `-${PENDING_MINUTES} minutes`);
  for (const o of old) cancelOrder(o.id);
}

export function cancelOrder(id) {
  tx(() => {
    const o = get('SELECT status FROM orders WHERE id = ?', id);
    if (!o || o.status !== 'pending') return;
    for (const it of all('SELECT variant_id, qty FROM order_items WHERE order_id = ?', id))
      if (it.variant_id) run('UPDATE variants SET stock = stock + ? WHERE id = ?', it.qty, it.variant_id);
    run(`UPDATE orders SET status = 'cancelled' WHERE id = ?`, id);
  });
}

/** Validate the customer's details. Returns an error text or null. */
export function validateCustomer(c) {
  for (const k of ['name', 'email', 'address', 'postcode', 'city'])
    if (!String(c[k] ?? '').trim()) return 'Please fill in all the required fields.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) return 'That email address does not look right.';
  return null;
}

/** Create a pending order and reserve stock. Throws Error with a customer-readable message if stock ran out. */
export function createOrder(items, c) {
  releaseExpired();
  const publicId = crypto.randomBytes(9).toString('base64url');
  return tx(() => {
    let subtotal = 0;
    for (const i of items) {
      const v = get('SELECT stock, price_cents FROM variants WHERE id = ?', i.id);
      if (!v || v.stock < i.qty) throw new Error(`Sorry, "${i.name}" no longer has enough stock.`);
      subtotal += v.price_cents * i.qty;
    }
    const { shippingCents, total } = shipping(subtotal);
    const r = run(
      `INSERT INTO orders (public_id, name, email, address, city, postcode, phone, note, subtotal_cents, shipping_cents, total_cents)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      publicId, c.name.trim(), c.email.trim(), c.address.trim(), c.city.trim(), c.postcode.trim(),
      (c.phone ?? '').trim(), (c.note ?? '').trim(), subtotal, shippingCents, total);
    const orderId = Number(r.lastInsertRowid);
    for (const i of items) {
      const v = get('SELECT price_cents FROM variants WHERE id = ?', i.id);
      run('INSERT INTO order_items (order_id, variant_id, name, size_g, qty, unit_cents) VALUES (?,?,?,?,?,?)',
        orderId, i.id, i.name, i.size_g, i.qty, v.price_cents);
      run('UPDATE variants SET stock = stock - ? WHERE id = ?', i.qty, i.id);
    }
    return get('SELECT * FROM orders WHERE id = ?', orderId);
  });
}

export const orderByPublicId = (pid) => get('SELECT * FROM orders WHERE public_id = ?', pid);
export const orderItems = (id) => all('SELECT * FROM order_items WHERE order_id = ?', id);

export function summaryText(o, items) {
  const lines = items.map((i) => `  ${i.qty} x ${i.name} ${sizeLabel(i.size_g)}  ${money(i.qty * i.unit_cents)}`.replace(/ {2,}(?=\S+$)/, '  '));
  return [...lines, '', `Items:    ${money(o.subtotal_cents)}`,
    `Shipping: ${o.shipping_cents ? money(o.shipping_cents) : 'Free'}`, `Total:    ${money(o.total_cents)}`].join('\n');
}

/** Idempotent: pending -> paid, then emails. Late payments of cancelled orders are re-accepted if stock allows. */
export async function markPaid(publicId, ref) {
  const changed = tx(() => {
    const o = orderByPublicId(publicId);
    if (!o || o.status === 'paid' || o.status === 'shipped') return null;
    if (o.status === 'cancelled') {
      const items = orderItems(o.id);
      for (const it of items) {
        const v = it.variant_id && get('SELECT stock FROM variants WHERE id = ?', it.variant_id);
        if (!v || v.stock < it.qty) { run(`UPDATE orders SET payment_ref = ? WHERE id = ?`, `LATE-PAID:${ref}`, o.id); return null; }
      }
      for (const it of items) run('UPDATE variants SET stock = stock - ? WHERE id = ?', it.qty, it.variant_id);
    }
    run(`UPDATE orders SET status = 'paid', paid_at = datetime('now'), payment_ref = ? WHERE id = ?`, ref, o.id);
    return orderByPublicId(publicId);
  });
  if (!changed) return null;
  const items = orderItems(changed.id);
  const summary = summaryText(changed, items);
  await sendMail({
    to: changed.email, subject: `Your ${config.storeName} order is confirmed`,
    text: `Hello ${changed.name},\n\nThank you for your order! We have received your payment.\n\n${summary}\n\n` +
      `We will ship to:\n${changed.name}\n${changed.address}\n${changed.postcode} ${changed.city}\n\n` +
      `You will get another email when it is on its way.\nOrder reference: ${changed.public_id}\n\n${config.storeName}`,
  });
  if (config.ownerEmail)
    await sendMail({ to: config.ownerEmail, subject: `New order from ${changed.name}`, text: `${summary}\n\n${config.baseUrl}/admin` });
  return changed;
}

export async function markShipped(id) {
  const o = get('SELECT * FROM orders WHERE id = ?', id);
  if (!o || o.status !== 'paid') return false;
  run(`UPDATE orders SET status = 'shipped', shipped_at = datetime('now') WHERE id = ?`, id);
  await sendMail({
    to: o.email, subject: `Your ${config.storeName} order is on its way`,
    text: `Hello ${o.name},\n\nGood news: your order is shipped to\n${o.address}, ${o.postcode} ${o.city}.\n\nOrder reference: ${o.public_id}\n\n${config.storeName}`,
  });
  return true;
}
