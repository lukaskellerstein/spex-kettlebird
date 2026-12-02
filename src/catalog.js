export const TEA_CATEGORIES = ['green', 'black', 'oolong', 'herbal'];
export const CATEGORIES = [...TEA_CATEGORIES, 'teapot', 'cup'];
export const SIZES = ['50 g', '100 g', '250 g'];

const isTea = (c) => TEA_CATEGORIES.includes(c);

function checkVariants(category, variants) {
  if (!variants.length) throw new Error('at least one price is required');
  if (!isTea(category) && variants.length > 1) throw new Error('teapots and cups have no size');
  for (const v of variants) {
    if (!isTea(category) && v.label) throw new Error('teapots and cups have no size');
    if (!Number.isInteger(v.priceCents) || v.priceCents < 0) throw new Error('price must be zero or more');
    if (!Number.isInteger(v.stock) || v.stock < 0) throw new Error('stock must be zero or more');
  }
}

export function createProduct(db, p) {
  const name = (p.name ?? '').trim();
  if (!name) throw new Error('name is required');
  if (!CATEGORIES.includes(p.category)) throw new Error('unknown category');
  const variants = p.variants ?? [{ label: '', priceCents: p.priceCents, stock: p.stock ?? 0 }];
  checkVariants(p.category, variants);
  db.exec('BEGIN');
  try {
    const { lastInsertRowid: id } = db.prepare(
      'INSERT INTO products (name, category, description, image, hidden) VALUES (?, ?, ?, ?, ?)'
    ).run(name, p.category, p.description ?? '', p.image ?? '', p.hidden ? 1 : 0);
    const ins = db.prepare('INSERT INTO variants (product_id, label, price_cents, stock, sort) VALUES (?, ?, ?, ?, ?)');
    variants.forEach((v, i) => ins.run(id, v.label ?? '', v.priceCents, v.stock, i));
    db.exec('COMMIT');
    return Number(id);
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function updateProduct(db, id, p) {
  const cur = getAny(db, id);
  if (!cur) throw new Error('no such product');
  const name = (p.name ?? cur.name).trim();
  if (!name) throw new Error('name is required');
  const category = p.category ?? cur.category;
  if (!CATEGORIES.includes(category)) throw new Error('unknown category');
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE products SET name=?, category=?, description=?, image=?, hidden=? WHERE id=?').run(
      name, category, p.description ?? cur.description, p.image ?? cur.image,
      (p.hidden ?? cur.hidden) ? 1 : 0, id);
    if (p.variants) {
      const merged = p.variants.map(v => {
        const old = v.id ? cur.variants.find(o => o.id === v.id) : null;
        return { id: v.id, label: v.label ?? old?.label ?? '', priceCents: v.priceCents ?? old?.priceCents, stock: v.stock ?? old?.stock };
      });
      checkVariants(category, merged);
      const upd = db.prepare('UPDATE variants SET label=?, price_cents=?, stock=?, sort=? WHERE id=? AND product_id=?');
      const ins = db.prepare('INSERT INTO variants (product_id, label, price_cents, stock, sort) VALUES (?, ?, ?, ?, ?)');
      const keep = merged.filter(v => v.id).map(v => v.id);
      for (const old of cur.variants) if (!keep.includes(old.id)) db.prepare('DELETE FROM variants WHERE id = ?').run(old.id);
      merged.forEach((v, i) => v.id ? upd.run(v.label, v.priceCents, v.stock, i, v.id, id) : ins.run(id, v.label, v.priceCents, v.stock, i));
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function shape(db, row) {
  if (!row) return undefined;
  const variants = db.prepare('SELECT id, label, price_cents, stock FROM variants WHERE product_id = ? ORDER BY sort, id')
    .all(row.id).map(v => ({ id: v.id, label: v.label, priceCents: v.price_cents, stock: v.stock }));
  return {
    id: row.id, name: row.name, category: row.category, description: row.description,
    image: row.image, hidden: !!row.hidden, variants,
    inStock: variants.some(v => v.stock > 0),
  };
}

export const getAny = (db, id) => shape(db, db.prepare('SELECT * FROM products WHERE id = ?').get(id));
export const getVisible = (db, id) => shape(db, db.prepare('SELECT * FROM products WHERE id = ? AND hidden = 0').get(id));

export function listVisible(db, category) {
  const rows = category
    ? db.prepare('SELECT * FROM products WHERE hidden = 0 AND category = ? ORDER BY name').all(category)
    : db.prepare('SELECT * FROM products WHERE hidden = 0 ORDER BY name').all();
  return rows.map(r => shape(db, r));
}

export const listAll = (db) => db.prepare('SELECT * FROM products ORDER BY category, name').all().map(r => shape(db, r));
