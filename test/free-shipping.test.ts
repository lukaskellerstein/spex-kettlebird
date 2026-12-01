import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { totalsOf, type BasketLine } from '../src/basket.ts';
import { confirmationMail, senderOf } from '../src/confirmation-mail.ts';
import { MIGRATIONS, openDb } from '../src/db.ts';
import { markPaid, readOrder } from '../src/orders.ts';
import { addProduct, type NewProduct } from '../src/products.ts';
import { FREE_SHIPPING_START, shippingRule } from '../src/settings.ts';
import { t } from '../src/texts.ts';
import { freshDataFile, goodAddress, outboxMails, serve, Visitor } from './helpers.ts';

function item(over: Partial<NewProduct>): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

function line(price: number, quantity = 1): BasketLine {
  return { productId: 1, grams: 100, name: 'Sencha', price, quantity, stock: 10, lineTotal: price * quantity };
}

/** The subtotal, shipping and total rows of a basket or checkout page. */
function totals(html: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const m of html.matchAll(/<tr class="(subtotal|shipping|total)">[\s\S]*?<td class="money">([^<]*)<\/td>/g)) {
    found[m[1]!] = m[2]!;
  }
  return found;
}

test('the free-shipping limit is a setting with the start value 1 000 Kč', () => {
  assert.equal(FREE_SHIPPING_START, 1000);
  const file = freshDataFile();
  const db = openDb(file);
  assert.deepEqual(shippingRule(db), { charge: 99, freeOver: 1000 });
  db.prepare('UPDATE settings SET free_shipping_over = NULL').run();
  db.close();
  assert.deepEqual(shippingRule(openDb(file)), { charge: 99, freeOver: null });
});

test('shipping is free only when the subtotal is more than the limit', () => {
  const rule = { charge: 99, freeOver: 1000 };
  assert.deepEqual(totalsOf([line(1000)], rule), { subtotal: 1000, shipping: 99, total: 1099 });
  assert.deepEqual(totalsOf([line(1001)], rule), { subtotal: 1001, shipping: 0, total: 1001 });
  assert.deepEqual(totalsOf([line(500), line(1, 501)], rule), { subtotal: 1001, shipping: 0, total: 1001 });
  // Only the goods count: 950 Kč plus 99 Kč shipping is more than 1 000 Kč, and still pays.
  assert.deepEqual(totalsOf([line(950)], rule), { subtotal: 950, shipping: 99, total: 1049 });
  assert.deepEqual(totalsOf([], rule), { subtotal: 0, shipping: 99, total: 99 });
});

test('an empty limit means no free shipping', () => {
  const rule = { charge: 99, freeOver: null };
  assert.deepEqual(totalsOf([line(50_000)], rule), { subtotal: 50_000, shipping: 99, total: 50_099 });
});

/** A shop with a 1 000 Kč teapot and a 1 Kč sample. */
async function shop(db: DatabaseSync) {
  const pot = addProduct(db, item({ kind: 'teaware', name: 'Litinová konvice', price: 1000 }));
  const sample = addProduct(db, item({ name: 'Vzorek', price: 1 }));
  const app = await serve(db);
  const visitor = new Visitor(app.url);
  return { app, visitor, pot, sample };
}

test('basket and checkout charge shipping at 1 000 Kč and ship free at 1 001 Kč', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, pot, sample } = await shop(db);
  ctx.after(app.close);

  await visitor.post('/basket/add', { product: String(pot) });
  const paying = { subtotal: t.price(1000), shipping: t.price(99), total: t.price(1099) };
  assert.deepEqual(totals(await visitor.page('/basket')), paying);
  assert.deepEqual(totals(await visitor.page('/checkout')), paying);

  await visitor.post('/basket/add', { product: String(sample), size: '100' });
  const free = { subtotal: t.price(1001), shipping: t.price(0), total: t.price(1001) };
  assert.deepEqual(totals(await visitor.page('/basket')), free);
  assert.deepEqual(totals(await visitor.page('/checkout')), free);

  db.prepare('UPDATE settings SET free_shipping_over = NULL').run();
  assert.deepEqual(totals(await visitor.page('/basket')), { ...free, shipping: t.price(99), total: t.price(1100) });
});

test('the saved order, the payment amount and the mail use the free shipping of the checkout', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, pot, sample } = await shop(db);
  ctx.after(app.close);
  await visitor.post('/basket/add', { product: String(pot) });
  await visitor.post('/basket/add', { product: String(sample), size: '100' });

  const payUrl = (await visitor.post('/checkout', goodAddress)).headers.get('location') ?? '';
  const order = db.prepare('SELECT subtotal, shipping, total FROM orders').get();
  assert.deepEqual({ ...order }, { subtotal: 1001, shipping: 0, total: 1001 });
  assert.match(await visitor.page(payUrl), new RegExp(`<strong>${t.price(1001)}</strong>`));

  const back = (await visitor.post(payUrl, { action: 'pay' })).headers.get('location') ?? '';
  assert.equal((await visitor.get(back)).status, 200);
  const [mail] = outboxMails(app.outbox);
  assert.ok(mail!.text.includes(`${t.shipping}: ${t.price(0)}`), 'shipping in the mail');
  assert.ok(mail!.text.includes(`${t.mail.total}: ${t.price(1001)}`), 'total in the mail');
});

test('the upgrade gives a running store the limit, and saved orders keep their shipping', () => {
  const file = freshDataFile();
  const before = openDb(file, MIGRATIONS.slice(0, 11));
  // Two orders as the store of that time wrote them: one paid, one pending.
  const pot = Number(
    before.prepare("INSERT INTO products (name, kind, price, stock) VALUES ('Konvice', 'teaware', 1290, 5)").run().lastInsertRowid,
  );
  const order = before.prepare(
    `INSERT INTO orders (token, status, number, basket_id, name, street, city, postal_code, email,
                         subtotal, shipping, total, payment_provider, created_at, paid_at)
     VALUES (?, ?, ?, ?, 'Jana', 'Dlouhá 12', 'Praha', '110 00', 'jana@example.cz', 1290, 99, 1389, 'fake', ?, ?)`,
  );
  const line = before.prepare("INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (?, ?, 'Konvice', 1290, 1)");
  const at = '2026-03-05T13:04:00Z';
  line.run(Number(order.run('paid', 'paid', '2026-0001', 'b'.repeat(22), at, at).lastInsertRowid), pot);
  const pending = Number(order.run('pending', 'pending', null, 'b'.repeat(22), at, null).lastInsertRowid);
  line.run(pending, pot);
  const token = 'pending';
  before.close();

  const db = openDb(file);
  assert.deepEqual(shippingRule(db), { charge: 99, freeOver: 1000 });
  const rows = db.prepare('SELECT subtotal, shipping, total FROM orders ORDER BY id').all();
  assert.deepEqual(rows.map((r) => ({ ...r })), [
    { subtotal: 1290, shipping: 99, total: 1389 },
    { subtotal: 1290, shipping: 99, total: 1389 },
  ]);

  markPaid(db, pending, new Date('2026-12-02T09:00:00Z'));
  const late = readOrder(db, token)!;
  assert.equal(late.shipping, 99);
  assert.equal(late.total, 1389);
  const mail = confirmationMail({ ...late, number: late.number! }, senderOf('obchod@kettlebird.invalid'));
  assert.ok(mail.text.includes(`${t.shipping}: ${t.price(99)}`));
});

/** The line under the basket table that names the free-shipping rule, or undefined. */
function ruleLine(html: string): string | undefined {
  return html.match(/<p class="shipping-rule">([^<]*)<\/p>/)?.[1];
}

test('basket and checkout name the free-shipping rule, with the limit from the settings', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, sample } = await shop(db);
  ctx.after(app.close);
  await visitor.post('/basket/add', { product: String(sample), size: '100' });

  const rule = `Doprava zdarma pro objednávky nad ${t.price(1000)}`;
  assert.equal(t.freeShippingRule(1000), rule);
  assert.equal(ruleLine(await visitor.page('/basket')), rule);
  assert.equal(ruleLine(await visitor.page('/checkout')), rule);

  db.prepare('UPDATE settings SET free_shipping_over = 1500').run();
  assert.equal(ruleLine(await visitor.page('/basket')), `Doprava zdarma pro objednávky nad ${t.price(1500)}`);
  assert.equal(ruleLine(await visitor.page('/checkout')), `Doprava zdarma pro objednávky nad ${t.price(1500)}`);

  db.prepare('UPDATE settings SET free_shipping_over = NULL').run();
  for (const path of ['/basket', '/checkout']) {
    const html = await visitor.page(path);
    assert.equal(ruleLine(html), undefined, path);
    assert.ok(!html.includes('Doprava zdarma'), path);
  }
});
