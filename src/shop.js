// Store rules: catalogue, basket pricing, orders and stock. No HTTP in here.
import crypto from 'node:crypto';
import { tx } from './db.js';
import { config } from './config.js';

export const SIZES = [50, 100, 250];
export const LOW_STOCK = 5;
export const MAX_QTY = 20;

export class UserError extends Error {}

export function slugify(text) {
  return String(text).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
}

/** "12.50" / "12,5" -> 1250. Returns null when it is not a price. */
export function parsePrice(text) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(parseFloat(s) * 100);
}

export function parseStock(text) {
  const s = String(text ?? '').trim();
  if (!/^\d{1,6}$/.test(s)) return null;
  return parseInt(s, 10);
}

// ---------- catalogue ----------

export function listCategories(db) {
  return db.prepare('SELECT * FROM categories ORDER BY sort, name').all();
}

function attachVariants(db, products, { includeInactive }) {
  if (!products.length) return products;
  const q = `SELECT * FROM variants WHERE product_id IN (${products.map(() => '?').join(',')})
             ${includeInactive ? '' : 'AND active = 1'} ORDER BY sort, grams, id`;
  const rows = db.prepare(q).all(...products.map((p) => p.id));
  for (const p of products) {
    p.variants = rows.filter((v) => v.product_id === p.id);
    const inStock = p.variants.filter((v) => v.active && v.stock > 0);
    p.inStock = inStock.length > 0;
    p.lowStock = p.inStock && inStock.every((v) => v.stock <= LOW_STOCK);
    const prices = p.variants.filter((v) => v.active).map((v) => v.price_cents);
    p.fromPrice = prices.length ? Math.min(...prices) : null;
  }
  return products;
}

const PRODUCT_SQL = `SELECT p.*, c.slug AS category_slug, c.name AS category_name
  FROM products p JOIN categories c ON c.id = p.category_id`;

/** Products for the shop window (hidden ones left out) or for the back office (all). */
export function listProducts(db, { categorySlug, admin = false } = {}) {
  const where = [];
  const args = [];
  if (!admin) where.push('p.active = 1');
  if (categorySlug) { where.push('c.slug = ?'); args.push(categorySlug); }
  const sql = `${PRODUCT_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.sort, p.name`;
  const products = db.prepare(sql).all(...args);
  return attachVariants(db, products, { includeInactive: admin });
}

export function getProduct(db, { slug, id, admin = false }) {
  const row = slug !== undefined
    ? db.prepare(`${PRODUCT_SQL} WHERE p.slug = ?`).get(slug)
    : db.prepare(`${PRODUCT_SQL} WHERE p.id = ?`).get(id);
  if (!row || (!admin && !row.active)) return null;
  return attachVariants(db, [row], { includeInactive: admin })[0];
}

export function stockLabel(v) {
  if (v.stock <= 0) return 'Sold out';
  if (v.stock <= LOW_STOCK) return `Only ${v.stock} left`;
  return 'In stock';
}

function uniqueSlug(db, base, exceptId) {
  let slug = base;
  for (let i = 2; ; i++) {
    const hit = db.prepare('SELECT id FROM products WHERE slug = ?').get(slug);
    if (!hit || hit.id === exceptId) return slug;
    slug = `${base}-${i}`;
  }
}

/**
 * Create or update a product from the back-office form.
 * input: { id?, name, description, categoryId, active, image?, variants: [{grams?, price, stock, active}] }
 * Prices and stock arrive as text and are validated here.
 */
export function saveProduct(db, input) {
  const errors = [];
  const name = String(input.name ?? '').trim();
  if (!name) errors.push('Give the product a name.');
  if (name.length > 120) errors.push('The name is too long.');
  const description = String(input.description ?? '').trim().slice(0, 4000);
  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(input.categoryId));
  if (!category) errors.push('Pick a kind.');
  const sized = category && category.slug !== 'teaware' ? 1 : 0;

  const variants = [];
  (input.variants || []).forEach((v) => {
    const label = sized ? `${v.grams} g` : '';
    const active = v.active ? 1 : 0;
    const blankRow = String(v.price ?? '').trim() === '' && String(v.stock ?? '').trim() === '';
    if (sized && blankRow && !active) return; // size not sold, nothing typed
    const price = parsePrice(v.price);
    const stock = parseStock(v.stock === '' || v.stock === undefined ? '0' : v.stock);
    if (price === null) errors.push(`${label || 'Price'}: enter a price like 12.50.`);
    if (stock === null) errors.push(`${label || 'Stock'}: enter the stock as a whole number.`);
    if (price !== null && stock !== null) variants.push({ label, grams: sized ? Number(v.grams) : null, price, stock, active });
  });
  if (!errors.length && !variants.length) errors.push('Add at least one price.');
  if (errors.length) throw Object.assign(new UserError(errors.join(' ')), { errors });

  return tx(db, () => {
    let id = input.id ? Number(input.id) : null;
    const active = input.active ? 1 : 0;
    if (id) {
      const old = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
      if (!old) throw new UserError('That product does not exist.');
      const slug = old.name === name ? old.slug : uniqueSlug(db, slugify(name), id);
      db.prepare(`UPDATE products SET category_id=?, slug=?, name=?, description=?, sized=?, active=?,
                  image=COALESCE(?, image) WHERE id=?`)
        .run(category.id, slug, name, description, sized, active, input.image ?? null, id);
    } else {
      const r = db.prepare(`INSERT INTO products (category_id, slug, name, description, image, sized, active)
                            VALUES (?,?,?,?,?,?,?)`)
        .run(category.id, uniqueSlug(db, slugify(name)), name, description, input.image ?? null, sized, active);
      id = Number(r.lastInsertRowid);
    }
    const existing = db.prepare('SELECT * FROM variants WHERE product_id = ?').all(id);
    const keep = new Set();
    variants.forEach((v, i) => {
      const match = existing.find((e) => (sized ? e.grams === v.grams : true) && !keep.has(e.id));
      if (match) {
        keep.add(match.id);
        db.prepare('UPDATE variants SET label=?, grams=?, price_cents=?, stock=?, active=?, sort=? WHERE id=?')
          .run(v.label, v.grams, v.price, v.stock, v.active, i, match.id);
      } else {
        const r = db.prepare('INSERT INTO variants (product_id,label,grams,price_cents,stock,active,sort) VALUES (?,?,?,?,?,?,?)')
          .run(id, v.label, v.grams, v.price, v.stock, v.active, i);
        keep.add(Number(r.lastInsertRowid));
      }
    });
    // Sizes that are no longer offered stay in the database (old orders point at them) but are switched off.
    for (const e of existing) if (!keep.has(e.id)) db.prepare('UPDATE variants SET active = 0 WHERE id = ?').run(e.id);
    return id;
  });
}

export function setProductActive(db, id, active) {
  db.prepare('UPDATE products SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
}

// ---------- basket ----------

/** Cookie text "12:2,15:1" -> Map(variantId -> qty). Anything odd is ignored. */
export function parseBasket(text) {
  const m = new Map();
  for (const part of String(text || '').split(',')) {
    const [a, b] = part.split(':');
    const id = Number(a);
    const qty = Number(b);
    if (Number.isInteger(id) && id > 0 && Number.isInteger(qty) && qty > 0) m.set(id, Math.min(qty, MAX_QTY));
  }
  return m;
}

export function serializeBasket(map) {
  return [...map].filter(([, q]) => q > 0).map(([id, q]) => `${id}:${q}`).join(',');
}

export function shippingFor(subtotal) {
  if (subtotal === 0) return 0;
  if (config.freeShippingFrom > 0 && subtotal >= config.freeShippingFrom) return 0;
  return config.shippingFlat;
}

/** Look the basket up in the database. Prices always come from the database, never from the browser. */
export function priceBasket(db, basket) {
  const lines = [];
  const problems = [];
  for (const [variantId, wanted] of basket) {
    const v = db.prepare(`SELECT v.*, p.name AS product_name, p.slug AS product_slug, p.image AS image, p.active AS product_active
                          FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`).get(variantId);
    if (!v || !v.active || !v.product_active) { continue; } // quietly dropped: no longer sold
    const qty = Math.min(wanted, v.stock);
    const title = v.label ? `${v.product_name} (${v.label})` : v.product_name;
    if (qty <= 0) { problems.push(`${title} is sold out and was taken out of your basket.`); continue; }
    if (qty < wanted) problems.push(`Only ${v.stock} of ${title} left; we changed the amount.`);
    lines.push({ variantId, qty, title, productName: v.product_name, label: v.label, slug: v.product_slug,
      image: v.image, unit: v.price_cents, total: v.price_cents * qty, stock: v.stock });
  }
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const shipping = shippingFor(subtotal);
  return { lines, problems, subtotal, shipping, total: subtotal + shipping,
    count: lines.reduce((s, l) => s + l.qty, 0) };
}

export function basketToMap(lines) {
  return new Map(lines.map((l) => [l.variantId, l.qty]));
}

// ---------- orders ----------

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

export function validateCustomer(input) {
  const f = (k, max = 200) => String(input[k] ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  const c = {
    name: f('name', 120), email: f('email', 200), address1: f('address1'), address2: f('address2'),
    postal_code: f('postal_code', 20), city: f('city', 100), note: String(input.note ?? '').trim().slice(0, 500),
  };
  const errors = {};
  if (!c.name) errors.name = 'Please enter your name.';
  if (!EMAIL_RE.test(c.email)) errors.email = 'Please enter a valid email address.';
  if (!c.address1) errors.address1 = 'Please enter your street and number.';
  if (!c.postal_code) errors.postal_code = 'Please enter your postal code.';
  if (!c.city) errors.city = 'Please enter your city.';
  if (input.country_ok !== 'on' && input.country_ok !== '1') errors.country_ok = `Please confirm the address is in ${config.country}.`;
  return { customer: c, errors };
}

function orderNumber(id) {
  return `KB-${String(1000 + id)}`;
}

/** Create the order and take the stock out of the shelf at the same moment, so nobody can buy the last tin twice. */
export function createOrder(db, customer, basket) {
  return tx(db, () => {
    const priced = priceBasket(db, basket);
    if (!priced.lines.length) throw new UserError('Your basket is empty.');
    if (priced.problems.length) throw Object.assign(new UserError(priced.problems.join(' ')), { stockChanged: true });
    const token = crypto.randomBytes(18).toString('base64url');
    const r = db.prepare(`INSERT INTO orders (token,name,email,address1,address2,postal_code,city,country,note,
        subtotal_cents,shipping_cents,total_cents,currency) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(token, customer.name, customer.email, customer.address1, customer.address2, customer.postal_code,
        customer.city, config.country, customer.note, priced.subtotal, priced.shipping, priced.total, config.currency);
    const orderId = Number(r.lastInsertRowid);
    for (const l of priced.lines) {
      const upd = db.prepare('UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?').run(l.qty, l.variantId, l.qty);
      if (upd.changes !== 1) throw new UserError(`${l.title} just sold out.`);
      db.prepare('INSERT INTO order_items (order_id,variant_id,product_name,variant_label,unit_price_cents,qty) VALUES (?,?,?,?,?,?)')
        .run(orderId, l.variantId, l.productName, l.label, l.unit, l.qty);
    }
    return getOrder(db, orderId);
  });
}

export function getOrder(db, id) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  return o ? withItems(db, o) : null;
}

export function getOrderByToken(db, token) {
  const o = db.prepare('SELECT * FROM orders WHERE token = ?').get(String(token));
  return o ? withItems(db, o) : null;
}

function withItems(db, o) {
  o.number = orderNumber(o.id);
  o.items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(o.id);
  return o;
}

export function setPaymentRef(db, orderId, provider, ref) {
  db.prepare('UPDATE orders SET payment_provider = ?, payment_ref = ? WHERE id = ?').run(provider, ref, orderId);
}

/**
 * Payment arrived. Safe to call many times (webhook + browser return): returns true only the first time.
 * If the unpaid reservation had already expired, we try to take the stock again; the customer has paid, so
 * the order stands even if the shelf is short, and a note tells the shop to check.
 */
export function markPaid(db, orderId) {
  return tx(db, () => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!o || o.status === 'paid' || o.status === 'shipped') return false;
    let note = o.note;
    if (o.status === 'cancelled') {
      let short = false;
      for (const it of db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId)) {
        if (!it.variant_id) continue;
        const r = db.prepare('UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?').run(it.qty, it.variant_id, it.qty);
        if (r.changes !== 1) {
          short = true;
          db.prepare('UPDATE variants SET stock = 0 WHERE id = ?').run(it.variant_id);
        }
      }
      if (short) note = `${note ? note + '\n' : ''}[Shop] Paid after the reservation ran out and stock was short. Check the shelf.`;
    }
    db.prepare(`UPDATE orders SET status='paid', paid_at=datetime('now'), note=? WHERE id=?`).run(note, orderId);
    return true;
  });
}

/** Unpaid order abandoned or payment failed: put the stock back. */
export function cancelUnpaid(db, orderId) {
  return tx(db, () => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!o || o.status !== 'awaiting_payment') return false;
    for (const it of db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId)) {
      if (it.variant_id) db.prepare('UPDATE variants SET stock = stock + ? WHERE id = ?').run(it.qty, it.variant_id);
    }
    db.prepare(`UPDATE orders SET status='cancelled' WHERE id=?`).run(orderId);
    return true;
  });
}

export function expireStaleOrders(db, minutes = config.reservationMinutes) {
  const rows = db.prepare(`SELECT id FROM orders WHERE status='awaiting_payment'
                           AND created_at <= datetime('now', ?)`).all(`-${Math.max(1, minutes)} minutes`);
  let n = 0;
  for (const r of rows) if (cancelUnpaid(db, r.id)) n++;
  return n;
}

export function markShipped(db, orderId) {
  const r = db.prepare(`UPDATE orders SET status='shipped', shipped_at=datetime('now'), seen=1
                        WHERE id=? AND status='paid'`).run(orderId);
  return r.changes === 1;
}

export function listOrders(db, { filter = 'open' } = {}) {
  const where = { open: `status = 'paid'`, shipped: `status = 'shipped'`, unpaid: `status IN ('awaiting_payment','cancelled')`, all: '1=1' }[filter] || '1=1';
  return db.prepare(`SELECT * FROM orders WHERE ${where} ORDER BY id DESC LIMIT 300`).all().map((o) => withItems(db, o));
}

export function orderCounts(db) {
  const row = db.prepare(`SELECT
      SUM(status='paid') AS open, SUM(status='paid' AND seen=0) AS fresh, SUM(status='shipped') AS shipped,
      SUM(status IN ('awaiting_payment','cancelled')) AS unpaid FROM orders`).get();
  return { open: row.open || 0, fresh: row.fresh || 0, shipped: row.shipped || 0, unpaid: row.unpaid || 0 };
}

export function markSeen(db, id) {
  db.prepare('UPDATE orders SET seen = 1 WHERE id = ?').run(id);
}
