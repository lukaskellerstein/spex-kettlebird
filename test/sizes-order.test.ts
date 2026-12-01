import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { confirmationMail } from '../src/confirmation-mail.ts';
import { MIGRATIONS, openDb } from '../src/db.ts';
import { readPaidOrder } from '../src/orders.ts';
import { addProduct, sizesOf } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { goodAddress, outboxMails, owner, serve, Visitor } from './helpers.ts';

function shop(db: DatabaseSync) {
  const sencha = addProduct(db, {
    name: 'Sencha',
    kind: 'green',
    description: '',
    sizes: { 50: { price: 180, stock: 3 }, 100: { price: 320, stock: 8 }, 250: { price: 720, stock: 2 } },
  });
  const pot = addProduct(db, { name: 'Konvice', kind: 'teaware', description: '', price: 1290, stock: 4 });
  return { sencha, pot };
}

async function fill(visitor: Visitor, { sencha, pot }: { sencha: number; pot: number }) {
  await visitor.post('/basket/update', { product: String(sencha), size: '50', quantity: '2' });
  await visitor.post('/basket/add', { product: String(sencha), size: '250' });
  await visitor.post('/basket/add', { product: String(pot) });
}

test('checkout, the order, the mail and the back office order page show the size of each line', async (ctx) => {
  const db = openDb(':memory:');
  const ids = shop(db);
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  await fill(visitor, ids);

  const checkout = await visitor.page('/checkout');
  assert.match(checkout, new RegExp(`<td class="name">Sencha</td>\\s*<td class="size">${t.size(50)}</td>`));
  assert.match(checkout, new RegExp(`<td class="name">Sencha</td>\\s*<td class="size">${t.size(250)}</td>`));

  const payUrl = (await visitor.post('/checkout', goodAddress)).headers.get('location') ?? '';
  await visitor.get((await visitor.post(payUrl, { action: 'pay' })).headers.get('location') ?? '');

  const order = readPaidOrder(db, String(db.prepare("SELECT number FROM orders WHERE status = 'paid'").get()?.number))!;
  assert.deepEqual(
    order.items.map((i) => [i.name, i.grams, i.price, i.quantity]),
    [['Sencha', 50, 180, 2], ['Sencha', 250, 720, 1], ['Konvice', null, 1290, 1]],
  );
  assert.equal(order.subtotal, 2 * 180 + 720 + 1290);

  const [mail] = outboxMails(app.outbox);
  const text = mail!.text.split('\r\n\r\n').slice(1).join('\r\n\r\n');
  assert.ok(text.includes(t.mail.line(t.sizedName('Sencha', 50), 2, 180)), text);
  assert.ok(text.includes(t.mail.line(t.sizedName('Sencha', 250), 1, 720)));
  assert.ok(text.includes(t.mail.line('Konvice', 1, 1290)));

  const admin = await owner(db, app.url);
  const page = await admin.page(`/admin/orders/${order.number}`);
  assert.ok(page.includes(`<td>${t.sizedName('Sencha', 50)}</td>`));
  assert.ok(page.includes(`<td>${t.sizedName('Sencha', 250)}</td>`));
  assert.ok(page.includes('<td>Konvice</td>'));
});

test('a paid order takes the stock of each size on its own', async (ctx) => {
  const db = openDb(':memory:');
  const ids = shop(db);
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  await fill(visitor, ids);
  const payUrl = (await visitor.post('/checkout', goodAddress)).headers.get('location') ?? '';
  await visitor.get((await visitor.post(payUrl, { action: 'pay' })).headers.get('location') ?? '');

  assert.deepEqual(
    sizesOf(db, ids.sencha).map((s) => [s.grams, s.stock]),
    [[50, 1], [100, 8], [250, 1]],
  );
  assert.equal(Number(db.prepare('SELECT stock FROM products WHERE id = ?').get(ids.pot)?.stock), 3);
});

test('the check before payment works for each size on its own', async (ctx) => {
  const db = openDb(':memory:');
  const ids = shop(db);
  const app = await serve(db);
  ctx.after(app.close);
  const visitor = new Visitor(app.url);
  await fill(visitor, ids);
  await visitor.page('/checkout');

  db.prepare('UPDATE product_sizes SET stock = 1 WHERE product_id = ? AND grams = 50').run(ids.sencha);
  const res = await visitor.post('/checkout', goodAddress);
  assert.equal(res.status, 409);
  const html = await res.text();
  assert.ok(html.includes(t.basketFix(t.sizedName('Sencha', 50), 1)));
  assert.ok(!html.includes(t.sizedName('Sencha', 250) + ':'), 'the 250 g line did not change');
});

test('orders made before the upgrade still show the same lines and totals', async (ctx) => {
  const db = openDb(':memory:', MIGRATIONS.slice(0, 12));
  const sencha = Number(
    db.prepare("INSERT INTO products (name, kind, price, stock) VALUES ('Sencha', 'green', 320, 5)").run().lastInsertRowid,
  );
  db.prepare(
    `INSERT INTO orders (token, status, number, basket_id, name, street, city, postal_code, email,
                         subtotal, shipping, total, payment_provider, created_at, paid_at)
     VALUES ('old', 'paid', '2026-0001', ?, 'Jana', 'Dlouhá 12', 'Praha', '110 00', 'jana@example.cz',
             640, 99, 739, 'fake', '2026-03-05T13:00:00Z', '2026-03-05T13:04:00Z')`,
  ).run('b'.repeat(22));
  db.prepare("INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (1, ?, 'Sencha', 320, 2)").run(sencha);
  for (const step of MIGRATIONS.slice(12)) step(db);

  const order = readPaidOrder(db, '2026-0001')!;
  assert.deepEqual(order.items, [{ productId: sencha, grams: null, name: 'Sencha', price: 320, quantity: 2 }]);
  assert.deepEqual([order.subtotal, order.shipping, order.total], [640, 99, 739]);
  assert.ok(confirmationMail({ ...order, number: '2026-0001' }).text.includes(`- ${t.mail.line('Sencha', 2, 320)}\n`));

  const app = await serve(db);
  ctx.after(app.close);
  const page = await (await owner(db, app.url)).page('/admin/orders/2026-0001');
  assert.ok(page.includes('<td>Sencha</td>'));
  assert.ok(page.includes(t.price(739)));
});
