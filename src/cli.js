// Command line helpers:
//   node src/cli.js admin add EMAIL        create or reset an admin (asks for the password)
//   node src/cli.js admin list | remove EMAIL
//   node src/cli.js seed                   add a few sample teas (only when the shop is empty)
import readline from 'node:readline';
import { defaultDbFile, openDb } from './db.js';
import { addAdmin } from './auth.js';
import { saveProduct } from './shop.js';

const [cmd, sub, arg] = process.argv.slice(2);
const db = openDb(defaultDbFile());

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); else rl.output.write(''); };
    rl.question(question, (a) => { rl.output.write('\n'); rl.close(); resolve(a); });
  });
}

async function main() {
  if (cmd === 'admin' && sub === 'add' && arg) {
    const password = process.env.ADMIN_PASSWORD || await askHidden('Password (10+ characters): ');
    console.log(`Admin ${addAdmin(db, arg, password)}: ${arg}`);
  } else if (cmd === 'admin' && sub === 'list') {
    for (const a of db.prepare('SELECT email FROM admins').all()) console.log(a.email);
  } else if (cmd === 'admin' && sub === 'remove' && arg) {
    const r = db.prepare('DELETE FROM admins WHERE email = ?').run(arg.toLowerCase());
    console.log(r.changes ? 'Removed.' : 'No such admin.');
  } else if (cmd === 'seed') {
    if (db.prepare('SELECT COUNT(*) AS n FROM products').get().n) { console.log('The shop already has products; nothing added.'); return; }
    const cat = (slug) => db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug).id;
    const tea = (name, slug, description, prices, stock = 20) => saveProduct(db, {
      name, categoryId: cat(slug), description, active: true,
      variants: [50, 100, 250].map((g, i) => ({ grams: g, price: prices[i], stock: String(stock), active: true })),
    });
    tea('Sencha Fukamushi', 'green', 'A deep-steamed Japanese green tea. Soft, sweet and grassy.', ['6.50', '11.90', '26.00']);
    tea('Jasmine Pearls', 'green', 'Green tea rolled into pearls and scented with jasmine blossom.', ['7.90', '14.50', '32.00']);
    tea('Assam Breakfast', 'black', 'A strong, malty black tea. Good with milk.', ['4.90', '8.90', '19.50']);
    tea('Darjeeling First Flush', 'black', 'Light, floral and a little bit muscatel.', ['9.50', '17.90', '40.00'], 8);
    tea('Tie Guan Yin', 'oolong', 'A classic roasted oolong with orchid notes.', ['8.50', '15.50', '35.00']);
    tea('Mint & Lemon Balm', 'herbal', 'Caffeine-free, fresh and calming.', ['3.90', '6.90', '14.90']);
    for (const [name, text, price] of [['Cast-iron teapot', 'A 0.8 l teapot with a strainer.', '42.00'], ['Small porcelain cup', 'Handmade, 100 ml, no handle.', '9.50']]) {
      saveProduct(db, { name, categoryId: cat('teaware'), description: text, active: true, variants: [{ price, stock: '10', active: true }] });
    }
    console.log('Added sample products.');
  } else {
    console.log('Usage:\n  npm run admin -- add EMAIL | list | remove EMAIL\n  npm run seed');
    process.exitCode = 1;
  }
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });
