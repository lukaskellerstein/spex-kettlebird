import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { priceBasket } from '../src/basket.ts';
import { productById, updateProduct } from '../src/catalog.ts';
import {
  abandonPayment,
  BasketChanged,
  cancelOrder,
  markPaid,
  markShipped,
  orderById,
  placeOrder,
  setPaymentRef,
  sweepPendingOrders,
  validateCustomer,
} from '../src/orders.ts';
import { addDemoProducts, CUSTOMER, makeShop, stockOf } from './helpers.ts';

describe('basket pricing', () => {
  it('prices from the database, cuts to stock, drops sold-out and hidden items', () => {
    const { shop, db } = makeShop();
    const ids = addDemoProducts(shop);
    const priced = priceBasket(db, new Map([[ids.tea50, 2], [ids.tea100, 5], [ids.tea250, 1], [999, 1]]));
    assert.deepEqual(
      priced.lines.map((l) => [l.variantId, l.quantity]),
      [[ids.tea50, 2], [ids.tea100, 2]],
    );
    assert.equal(priced.subtotal, 2 * 650 + 2 * 1190);
    assert.equal(priced.changes.length, 2, 'one message for the cut, one for the sold-out size');
    assert.equal(priced.dirty, true);

    db.run('UPDATE products SET hidden = 1 WHERE id = ?', ids.potId);
    const hidden = priceBasket(db, new Map([[ids.pot, 1]]));
    assert.equal(hidden.lines.length, 0);
    assert.match(hidden.changes[0]!, /no longer for sale/);
  });

  it('adds shipping below the free-shipping amount only', () => {
    const { shop, db } = makeShop();
    const ids = addDemoProducts(shop);
    db.setSetting('shipping_fee', '490');
    db.setSetting('free_shipping_from', '5000');
    assert.equal(priceBasket(db, new Map([[ids.tea50, 1]])).shipping, 490);
    assert.equal(priceBasket(db, new Map([[ids.pot, 2]])).shipping, 0);
    db.setSetting('free_shipping_from', '0');
    assert.equal(priceBasket(db, new Map([[ids.pot, 2]])).shipping, 490, '0 means never free');
  });
});

describe('orders', () => {
  it('checks the customer form', () => {
    assert.deepEqual(validateCustomer(CUSTOMER), {});
    const errors = validateCustomer({ ...CUSTOMER, name: '', email: 'not-an-email', postcode: '' });
    assert.deepEqual(Object.keys(errors).sort(), ['email', 'name', 'postcode']);
  });

  it('reserves stock at checkout and gives it back on cancel', () => {
    const { shop } = makeShop();
    const ids = addDemoProducts(shop);
    const order = placeOrder(shop, new Map([[ids.tea50, 3], [ids.pot, 1]]), CUSTOMER);
    assert.equal(order.status, 'pending');
    assert.equal(order.total, 3 * 650 + 2900 + 490);
    assert.equal(stockOf(shop, ids.tea50), 7);
    assert.equal(stockOf(shop, ids.pot), 2);

    assert.equal(cancelOrder(shop, order.id), true);
    assert.equal(cancelOrder(shop, order.id), false, 'second cancel does nothing');
    assert.equal(stockOf(shop, ids.tea50), 10);
    assert.equal(stockOf(shop, ids.pot), 3);
  });

  it('cannot sell the last packet twice', () => {
    const { shop } = makeShop();
    const ids = addDemoProducts(shop);
    placeOrder(shop, new Map([[ids.tea100, 2]]), CUSTOMER);
    assert.equal(stockOf(shop, ids.tea100), 0);
    assert.throws(() => placeOrder(shop, new Map([[ids.tea100, 1]]), CUSTOMER), BasketChanged);
    assert.throws(() => placeOrder(shop, new Map(), CUSTOMER), BasketChanged);
  });

  it('marks paid once, and queues the confirmation and the shop alert', async () => {
    const { shop, db, transport } = makeShop();
    const ids = addDemoProducts(shop);
    const order = placeOrder(shop, new Map([[ids.tea50, 1]]), CUSTOMER);
    assert.equal(markPaid(shop, order.id), true);
    assert.equal(markPaid(shop, order.id), false);
    await shop.mailer.kick();
    assert.deepEqual(transport.sent.map((m) => m.to).sort(), [CUSTOMER.email, shop.config.shopEmail].sort());
    const confirmation = transport.sent.find((m) => m.to === CUSTOMER.email)!;
    assert.match(confirmation.subject, /order 1001/);
    assert.match(confirmation.text, /1 x Sencha, 50 g/);
    assert.match(confirmation.text, new RegExp(`/order/${order.token}`));
    assert.equal(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM emails WHERE sent_at IS NOT NULL')!.n, 2);
  });

  it('takes stock again if a payment arrives after the order was cancelled', () => {
    const { shop } = makeShop();
    const ids = addDemoProducts(shop);
    const order = placeOrder(shop, new Map([[ids.tea100, 2]]), CUSTOMER);
    cancelOrder(shop, order.id);
    placeOrder(shop, new Map([[ids.tea100, 2]]), CUSTOMER); // someone else bought them
    assert.equal(markPaid(shop, order.id), true);
    const paid = orderById(shop, order.id)!;
    assert.equal(paid.status, 'paid');
    assert.match(paid.problem, /after the order was cancelled/);
    assert.equal(stockOf(shop, ids.tea100), -2);
  });

  it('ships only paid orders and emails the customer', async () => {
    const { shop, transport } = makeShop();
    const ids = addDemoProducts(shop);
    const order = placeOrder(shop, new Map([[ids.pot, 1]]), CUSTOMER);
    assert.equal(markShipped(shop, order.id, 'TRACK123'), false, 'not paid yet');
    markPaid(shop, order.id);
    assert.equal(markShipped(shop, order.id, 'TRACK123'), true);
    await shop.mailer.kick();
    const shipped = transport.sent.find((m) => /on its way/.test(m.subject))!;
    assert.match(shipped.text, /TRACK123/);
  });

  it('tries a failed email again later', async () => {
    const { shop, db, transport } = makeShop();
    const ids = addDemoProducts(shop);
    const order = placeOrder(shop, new Map([[ids.pot, 1]]), CUSTOMER);
    transport.failNext = 2;
    markPaid(shop, order.id);
    await shop.mailer.kick();
    const failed = db.all<{ attempts: number; last_error: string; sent_at: string | null }>('SELECT * FROM emails');
    assert.ok(failed.every((e) => e.attempts === 1 && e.sent_at === null && /mail server is down/.test(e.last_error)));
    db.run(`UPDATE emails SET next_attempt_at = '2000-01-01'`);
    await shop.mailer.kick();
    assert.equal(transport.sent.length, 2);
  });

  it('sweeps old pending orders: paid ones become paid, others give stock back', async () => {
    const { shop, db, fake } = makeShop();
    const ids = addDemoProducts(shop);
    const paidLater = placeOrder(shop, new Map([[ids.tea50, 1]]), CUSTOMER);
    const abandoned = placeOrder(shop, new Map([[ids.tea50, 2]]), CUSTOMER);
    const neverStarted = placeOrder(shop, new Map([[ids.pot, 1]]), CUSTOMER);
    for (const o of [paidLater, abandoned]) {
      const { ref } = await fake.start(o, []);
      setPaymentRef(shop, o.id, ref);
    }
    fake.setState(`fake_${paidLater.token}`, 'paid');
    const fresh = placeOrder(shop, new Map([[ids.tea50, 1]]), CUSTOMER);
    db.run(`UPDATE orders SET created_at = '2000-01-01T00:00:00Z' WHERE id != ?`, fresh.id);

    await sweepPendingOrders(shop);
    assert.equal(orderById(shop, paidLater.id)!.status, 'paid');
    assert.equal(orderById(shop, abandoned.id)!.status, 'cancelled');
    assert.equal(orderById(shop, neverStarted.id)!.status, 'cancelled');
    assert.equal(orderById(shop, fresh.id)!.status, 'pending', 'a new order keeps its time to pay');
    assert.equal(stockOf(shop, ids.tea50), 10 - 1 - 1);
    assert.equal(stockOf(shop, ids.pot), 3);
  });

  it('abandoning a payment that was paid already keeps the order', async () => {
    const { shop, fake } = makeShop();
    const ids = addDemoProducts(shop);
    const order = placeOrder(shop, new Map([[ids.pot, 1]]), CUSTOMER);
    const { ref } = await fake.start(order, []);
    setPaymentRef(shop, order.id, ref);
    fake.setState(ref, 'paid');
    assert.equal(await abandonPayment(shop, orderById(shop, order.id)!), 'paid');
    assert.equal(orderById(shop, order.id)!.status, 'paid');
  });
});

describe('stock edits in the back office', () => {
  it('keeps sales that happened while the form was open', () => {
    const { shop } = makeShop();
    const ids = addDemoProducts(shop);
    const product = productById(shop.db, ids.potId)!;
    // The admin opens the form and sees stock 3. A customer buys 1 meanwhile.
    placeOrder(shop, new Map([[ids.pot, 1]]), CUSTOMER);
    // The admin adds 10 new teapots: types 13, saw 3.
    updateProduct(shop.db, product.id, {
      name: product.name,
      categoryId: product.category_id,
      description: product.description,
      hidden: false,
      variants: [{ sizeGrams: 0, price: 2900, stock: 13, stockBefore: 3, active: true }],
    });
    assert.equal(stockOf(shop, ids.pot), 12);
  });
});
