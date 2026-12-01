import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { addProduct, type NewProduct } from '../src/products.ts';
import { readOrder } from '../src/orders.ts';
import { t } from '../src/texts.ts';
import { basketLines, goodAddress, serve, Visitor } from './helpers.ts';

function item(over: Partial<NewProduct>): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

/** The stock of the 100 g size of a tea. */
function stockOf(db: DatabaseSync, id: number): number {
  return Number(db.prepare('SELECT stock FROM product_sizes WHERE product_id = ? AND grams = 100').get(id)?.stock);
}

function allOrders(db: DatabaseSync) {
  return db.prepare('SELECT status, number, paid_at FROM orders ORDER BY id').all();
}

/** A shop with two teas, a visitor with 2 × Sencha and 1 × Assam, and a started payment. */
async function startedPayment(db: DatabaseSync) {
  const sencha = addProduct(db, item({ stock: 5 }));
  const assam = addProduct(db, item({ kind: 'black', name: 'Assam', price: 240, stock: 3 }));
  const app = await serve(db);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/update', { product: String(sencha), size: '100', quantity: '2' });
  await visitor.post('/basket/add', { product: String(assam), size: '100' });
  const payUrl = (await visitor.post('/checkout', goodAddress)).headers.get('location') ?? '';
  const paymentId = payUrl.split('/').pop() ?? '';
  /** Pay or cancel on the fake page, and come back to the store. */
  const finish = async (action: 'pay' | 'cancel') => {
    const back = (await visitor.post(payUrl, { action })).headers.get('location') ?? '';
    return { back, res: await visitor.get(back) };
  };
  return { app, visitor, sencha, assam, payUrl, paymentId, finish };
}

test('a successful payment saves the order as paid, takes the stock, empties the basket, and thanks', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, sencha, assam, finish } = await startedPayment(db);
  ctx.after(app.close);

  const { back, res } = await finish('pay');
  assert.match(back, /^\/payment\/return\/[A-Za-z0-9_-]{22}$/);
  assert.equal(res.status, 200);
  const html = await res.text();

  const [order] = allOrders(db);
  assert.equal(order?.status, 'paid');
  assert.match(String(order?.number), /^\d{4}-\d{4}$/);
  assert.ok(order?.paid_at);
  assert.ok(html.includes(t.thanksTitle));
  assert.ok(html.includes(t.orderNumber(String(order?.number))));

  assert.equal(stockOf(db, sencha), 3);
  assert.equal(stockOf(db, assam), 2);
  const basket = await visitor.page('/basket');
  assert.equal(basketLines(basket).size, 0);
  assert.ok(basket.includes(t.basketEmpty));
});

test('the order keeps a copy of each name and price', async (ctx) => {
  const db = openDb(':memory:');
  const { app, sencha, finish } = await startedPayment(db);
  ctx.after(app.close);
  const { back } = await finish('pay');

  db.prepare("UPDATE products SET name = 'Sencha Premium', price = 999 WHERE id = ?").run(sencha);
  const order = readOrder(db, back.split('/').pop() ?? '');
  assert.ok(order);
  assert.deepEqual(
    order.items.map((i) => [i.name, i.price, i.quantity]),
    [
      ['Sencha', 320, 2],
      ['Assam', 240, 1],
    ],
  );
  assert.deepEqual(
    [order.subtotal, order.shipping, order.total],
    [880, 99, 979],
  );
  assert.deepEqual(
    [order.name, order.street, order.city, order.postalCode, order.email],
    ['Jana Nováková', 'Dlouhá 12', 'Praha', '110 00', 'jana@example.cz'],
  );
});

test('stock never goes below 0', async (ctx) => {
  const db = openDb(':memory:');
  const { app, sencha, finish } = await startedPayment(db);
  ctx.after(app.close);

  db.prepare('UPDATE product_sizes SET stock = 1 WHERE product_id = ? AND grams = 100').run(sencha);
  await finish('pay');
  assert.equal(stockOf(db, sencha), 0);
  assert.equal(allOrders(db)[0]?.status, 'paid');
});

test('a cancelled payment pays no order, changes no stock, and keeps the basket', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, sencha, assam, finish } = await startedPayment(db);
  ctx.after(app.close);

  const { res } = await finish('cancel');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/basket?notice=unpaid');
  assert.deepEqual(allOrders(db).map((o) => [o.status, o.number]), [['cancelled', null]]);
  assert.equal(stockOf(db, sencha), 5);
  assert.equal(stockOf(db, assam), 3);
  const basket = await visitor.page('/basket?notice=unpaid');
  assert.ok(basket.includes(t.basketNotice.unpaid));
  assert.deepEqual([...basketLines(basket)], [['Sencha', 2], ['Assam', 1]]);
});

test('a failed payment pays no order, changes no stock, and keeps the basket', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, sencha, payUrl, paymentId } = await startedPayment(db);
  ctx.after(app.close);

  app.payment.settle(paymentId, 'failed');
  const back = (await visitor.get(payUrl)).headers.get('location') ?? '';
  const res = await visitor.get(back);
  assert.equal(res.headers.get('location'), '/basket?notice=unpaid');
  assert.deepEqual(allOrders(db).map((o) => o.status), ['failed']);
  assert.equal(stockOf(db, sencha), 5);
  assert.equal(basketLines(await visitor.page('/basket')).size, 2);
});

test('the same payment result twice gives one paid order', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, sencha, finish } = await startedPayment(db);
  ctx.after(app.close);

  const { back, res } = await finish('pay');
  const first = await res.text();
  const again = await visitor.get(back);
  assert.equal(again.status, 200);
  const second = await again.text();

  const orders = allOrders(db);
  assert.equal(orders.length, 1);
  assert.ok(first.includes(t.orderNumber(String(orders[0]?.number))));
  assert.ok(second.includes(t.orderNumber(String(orders[0]?.number))));
  assert.equal(stockOf(db, sencha), 3, 'the stock goes down once');
});

test('each paid order gets the next number', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, sencha, finish } = await startedPayment(db);
  ctx.after(app.close);
  await finish('pay');

  await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  const payUrl = (await visitor.post('/checkout', goodAddress)).headers.get('location') ?? '';
  const back = (await visitor.post(payUrl, { action: 'pay' })).headers.get('location') ?? '';
  await visitor.get(back);

  const numbers = allOrders(db).map((o) => String(o.number));
  const year = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Prague', year: 'numeric' }).format(new Date());
  assert.deepEqual(numbers, [`${year}-0001`, `${year}-0002`]);
});

test('a payment that has not ended yet changes nothing', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor, sencha } = await startedPayment(db);
  ctx.after(app.close);

  const token = String(db.prepare('SELECT token FROM orders').get()?.token);
  const res = await visitor.get(`/payment/return/${token}`);
  assert.equal(res.status, 200);
  assert.ok((await res.text()).includes(t.paymentPending));
  assert.deepEqual(allOrders(db).map((o) => o.status), ['pending']);
  assert.equal(stockOf(db, sencha), 5);
  assert.equal(basketLines(await visitor.page('/basket')).size, 2);

  assert.equal((await visitor.get('/payment/return/AAAAAAAAAAAAAAAAAAAAAA')).status, 404);
});
