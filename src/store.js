// Catalog + basket queries shared by the storefront and the back office.
import { all, get } from './db.js';
import { sign, unsign } from './web.js';

export const SIZES = [50, 100, 250];

export const categories = () => all('SELECT * FROM categories ORDER BY sort, name');
export const categoryBySlug = (slug) => get('SELECT * FROM categories WHERE slug = ?', slug);

function withVariants(products) {
  for (const p of products) {
    p.variants = all('SELECT * FROM variants WHERE product_id = ? ORDER BY COALESCE(size_g, 0)', p.id);
    p.inStock = p.variants.some((v) => v.stock > 0);
    p.fromCents = p.variants.length ? Math.min(...p.variants.map((v) => v.price_cents)) : 0;
    p.sized = p.variants.some((v) => v.size_g !== null);
  }
  return products;
}

export function visibleProducts(categoryId) {
  const sql = `SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p
    JOIN categories c ON c.id = p.category_id WHERE p.hidden = 0 ${categoryId ? 'AND p.category_id = ?' : ''}
    ORDER BY p.sort, p.name`;
  return withVariants(categoryId ? all(sql, categoryId) : all(sql));
}

export function productById(id, { includeHidden = false } = {}) {
  const p = get(
    `SELECT p.*, c.name AS category_name, c.slug AS category_slug, c.is_tea FROM products p
     JOIN categories c ON c.id = p.category_id WHERE p.id = ? ${includeHidden ? '' : 'AND p.hidden = 0'}`, id);
  return p ? withVariants([p])[0] : null;
}

export function allProductsAdmin() {
  return withVariants(all(`SELECT p.*, c.name AS category_name FROM products p
    JOIN categories c ON c.id = p.category_id ORDER BY c.sort, p.name`));
}

export const sizeLabel = (g) => (g ? `${g} g` : '');

// ---- Basket: cookie "kb_basket" = signed "variantId:qty,variantId:qty" ----
export function readBasket(cookies) {
  const raw = unsign(cookies.kb_basket) ?? '';
  const lines = [];
  for (const part of raw.split(',')) {
    const [v, q] = part.split(':').map(Number);
    if (Number.isInteger(v) && Number.isInteger(q) && q > 0) lines.push({ variantId: v, qty: q });
  }
  return lines;
}
export const writeBasket = (lines) =>
  sign(lines.filter((l) => l.qty > 0).map((l) => `${l.variantId}:${l.qty}`).join(','));

// Resolve basket lines against current catalog: drops hidden/removed, clamps to stock.
export function resolveBasket(lines) {
  const items = [];
  for (const l of lines) {
    const v = get(
      `SELECT v.id, v.size_g, v.price_cents, v.stock, p.id AS product_id, p.name, p.image
       FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ? AND p.hidden = 0`, l.variantId);
    if (!v) continue;
    const qty = Math.min(l.qty, v.stock, 20);
    items.push({ ...v, wanted: l.qty, qty, lineCents: qty * v.price_cents, short: qty < l.qty });
  }
  return items.filter((i) => i.qty > 0 || i.short);
}

export function totals(items) {
  const subtotal = items.reduce((s, i) => s + i.lineCents, 0);
  return { subtotal, ...shipping(subtotal) };
}
import { config } from './config.js';
export function shipping(subtotal) {
  const shippingCents = subtotal === 0 || subtotal >= config.freeShippingOverCents ? 0 : config.shippingCents;
  return { shippingCents, total: subtotal + shippingCents };
}
