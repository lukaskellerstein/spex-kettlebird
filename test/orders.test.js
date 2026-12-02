import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, setSetting } from '../src/db.js';
import * as catalog from '../src/catalog.js';
import * as orders from '../src/orders.js';

const customer = { name: 'Eva Novak', email: 'eva@example.com', address: 'Long St 1', city: 'Brno', postcode: '60200' };

function setup() {
  const db = openDb(':memory:');
  const id = catalog.createProduct(db, { name: 'Sencha', category: 'green', priceCents: 850, stock: 5 });
  const variantId = catalog.getAny(db, id).variants[0].id;
  return { db, id, variantId };
}

test('the basket is priced from the database, with flat shipping added', () => {
  const { db, variantId } = setup();
  const priced = orders.priceBasket(db, [{ variantId, qty: 2 }]);
  assert.equal(priced.subtotalCents, 1700);
  assert.equal(priced.shippingCents, orders.DEFAULT_SHIPPING_CENTS);
  assert.equal(priced.totalCents, 1700 + orders.DEFAULT_SHIPPING_CENTS);
  assert.equal(priced.lines[0].name, 'Sencha');
});

test('shipping price can be changed in settings', () => {
  const { db, variantId } = setup();
  setSetting(db, 'shipping_cents', 300);
  assert.equal(orders.priceBasket(db, [{ variantId, qty: 1 }]).shippingCents, 300);
});

test('a basket asking for more than the stock is refused', () => {
  const { db, variantId } = setup();
  assert.throws(() => orders.priceBasket(db, [{ variantId, qty: 6 }]), /stock/);
});

test('a hidden product cannot be bought', () => {
  const { db, id, variantId } = setup();
  catalog.updateProduct(db, id, { hidden: true });
  assert.throws(() => orders.priceBasket(db, [{ variantId, qty: 1 }]), /available/);
});

test('an empty basket is refused', () => {
  const { db } = setup();
  assert.throws(() => orders.priceBasket(db, []), /empty/);
});

test('creating an order reserves the stock and stores a price snapshot', () => {
  const { db, id, variantId } = setup();
  const o = orders.createOrder(db, [{ variantId, qty: 2 }], customer);
  assert.equal(o.status, 'pending');
  assert.equal(catalog.getAny(db, id).variants[0].stock, 3);
  catalog.updateProduct(db, id, { variants: [{ id: variantId, priceCents: 9999 }] });
  assert.equal(orders.getByToken(db, o.token).items[0].unitCents, 850);
});

test('customer details are required and the email must look like an email', () => {
  const { db, variantId } = setup();
  for (const bad of [{ name: '' }, { email: 'nope' }, { address: ' ' }, { city: '' }, { postcode: '' }]) {
    assert.throws(() => orders.createOrder(db, [{ variantId, qty: 1 }], { ...customer, ...bad }), /required|email/);
  }
});

test('the last item cannot be sold twice', () => {
  const { db, variantId } = setup();
  orders.createOrder(db, [{ variantId, qty: 5 }], customer);
  assert.throws(() => orders.createOrder(db, [{ variantId, qty: 1 }], customer), /stock/);
});

test('marking an order paid works once and says whether it changed anything', () => {
  const { db, variantId } = setup();
  const o = orders.createOrder(db, [{ variantId, qty: 1 }], customer);
  assert.equal(orders.markPaid(db, o.token, 'pay_1'), true);
  assert.equal(orders.markPaid(db, o.token, 'pay_1'), false);
  assert.equal(orders.getByToken(db, o.token).status, 'paid');
});

test('an unpaid order can be cancelled and its stock returns', () => {
  const { db, id, variantId } = setup();
  const o = orders.createOrder(db, [{ variantId, qty: 2 }], customer);
  orders.cancelPending(db, o.token);
  assert.equal(catalog.getAny(db, id).variants[0].stock, 5);
  assert.equal(orders.getByToken(db, o.token).status, 'cancelled');
  assert.equal(orders.markPaid(db, o.token, 'late'), false);
});

test('pending orders older than the limit are expired and release their stock', () => {
  const { db, id, variantId } = setup();
  const o = orders.createOrder(db, [{ variantId, qty: 2 }], customer, new Date('2026-01-01T10:00:00Z'));
  assert.equal(orders.expirePending(db, new Date('2026-01-01T10:10:00Z')), 0);
  assert.equal(orders.expirePending(db, new Date('2026-01-01T12:00:00Z')), 1);
  assert.equal(orders.getByToken(db, o.token).status, 'cancelled');
  assert.equal(catalog.getAny(db, id).variants[0].stock, 5);
});

test('only paid orders can be shipped, and new orders are the paid, unshipped ones', () => {
  const { db, variantId } = setup();
  const o = orders.createOrder(db, [{ variantId, qty: 1 }], customer);
  assert.throws(() => orders.markShipped(db, o.id), /paid/);
  assert.equal(orders.listByStatus(db, 'paid').length, 0);
  orders.markPaid(db, o.token, 'p');
  assert.equal(orders.listByStatus(db, 'paid').length, 1);
  orders.markShipped(db, o.id);
  assert.equal(orders.listByStatus(db, 'paid').length, 0);
  assert.equal(orders.listByStatus(db, 'shipped')[0].status, 'shipped');
});
