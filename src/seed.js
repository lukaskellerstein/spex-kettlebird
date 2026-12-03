// Creates the categories (and, with --demo, a few sample products). Safe to run repeatedly.
import { all, get, run } from './db.js';

const CATS = [
  ['green', 'Green tea', 1], ['black', 'Black tea', 1], ['oolong', 'Oolong', 1], ['herbal', 'Herbal', 1],
  ['teapots', 'Teapots', 0], ['cups', 'Cups', 0],
];
CATS.forEach(([slug, name, tea], i) =>
  run('INSERT INTO categories (slug, name, is_tea, sort) VALUES (?,?,?,?) ON CONFLICT(slug) DO NOTHING', slug, name, tea, i));

if (process.argv.includes('--demo') && !get('SELECT 1 FROM products')) {
  const cat = (s) => get('SELECT id FROM categories WHERE slug = ?', s).id;
  const add = (c, name, desc, variants) => {
    const id = Number(run('INSERT INTO products (category_id, name, description) VALUES (?,?,?)', cat(c), name, desc).lastInsertRowid);
    for (const [size, price, stock] of variants) run('INSERT INTO variants (product_id, size_g, price_cents, stock) VALUES (?,?,?,?)', id, size, price, stock);
  };
  add('green', 'Sencha Morning', 'Fresh, grassy and bright. A good everyday green tea.', [[50, 690, 20], [100, 1190, 15], [250, 2490, 0]]);
  add('black', 'Assam Breakfast', 'Malty and strong. Lovely with a splash of milk.', [[50, 590, 30], [100, 990, 25], [250, 2090, 10]]);
  add('oolong', 'Milk Oolong', 'Soft, creamy and floral.', [[50, 890, 10], [100, 1590, 8], [250, 3490, 4]]);
  add('herbal', 'Evening Mint', 'Peppermint and lemon balm for a calm evening.', [[50, 490, 40], [100, 850, 30], [250, 1890, 12]]);
  add('teapots', 'Clay teapot 0.8 l', 'Hand-glazed clay teapot with a built-in strainer.', [[null, 3900, 5]]);
  add('cups', 'Small tea cup', 'Porcelain cup, 150 ml.', [[null, 790, 0]]);
}
console.log('Categories ready:', all('SELECT name FROM categories ORDER BY sort').map((c) => c.name).join(', '));
