import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';
import { priceBasket, type Basket } from '../src/basket.ts';
import { getProduct, listProducts } from '../src/catalog.ts';
import { shipping } from '../src/config.ts';
import { findOrder, orderTotals, placeOrder, readCustomer, type Customer } from '../src/orders.ts';
import { item, memoryStore } from './helpers.ts';

const good = {
  name: 'Jana Nováková',
  email: 'jana@example.cz',
  street: 'Korunní 12',
  city: 'Praha',
  postalCode: '120 00',
};

const form = (fields: Partial<Record<keyof Customer, string>>) => new URLSearchParams({ ...good, ...fields });

describe('readCustomer', () => {
  test('takes a good form as it is', () => {
    assert.deepEqual(readCustomer(form({})), { values: good, errors: {} });
  });

  test('trims the fields, makes each one line, and writes the postal code as "123 45"', () => {
    const { values, errors } = readCustomer(
      form({ name: '  Jana\n\tNováková ', street: 'Korunní\r\n12\u0000', postalCode: ' 12000 ' }),
    );
    assert.deepEqual(errors, {});
    assert.equal(values.name, 'Jana Nováková');
    assert.equal(values.street, 'Korunní 12');
    assert.equal(values.postalCode, '120 00');
  });

  test('asks for every field', () => {
    const { errors } = readCustomer(new URLSearchParams({ name: '   ' }));
    assert.deepEqual(Object.keys(errors), ['name', 'email', 'street', 'city', 'postalCode']);
    assert.equal(errors.name, 'Please give your name.');
    assert.equal(errors.postalCode, 'Please give the postal code.');
  });

  test('checks only the form of the email address', () => {
    for (const email of ['jana@example.cz', 'j.n+tea@mail.example.com', 'jana@xn--kvtina-2va.cz']) {
      assert.deepEqual(readCustomer(form({ email })).errors, {}, email);
    }
    for (const email of ['jana', 'jana@', '@example.cz', 'jana@example', 'jana@@example.cz', 'ja na@example.cz', 'jana@example..cz']) {
      assert.match(readCustomer(form({ email })).errors.email ?? '', /does not look like an email address/, email);
    }
  });

  test('takes only a Czech postal code', () => {
    for (const postalCode of ['110 00', '11000', '798 62', '100 00']) {
      assert.deepEqual(readCustomer(form({ postalCode })).errors, {}, postalCode);
    }
    // Slovak codes (0, 8, 9), too short, too long, letters, and a foreign form.
    for (const postalCode of ['811 01', '040 01', '911 01', '1100', '110 000', 'PSČ 11000', 'SW1A 1AA', '10-001']) {
      assert.match(readCustomer(form({ postalCode })).errors.postalCode ?? '', /We ship only inside Czechia/, postalCode);
    }
  });

  test('refuses a field that is too long', () => {
    const { errors } = readCustomer(form({ name: 'x'.repeat(101), city: 'y'.repeat(100) }));
    assert.deepEqual(errors, { name: 'Please use at most 100 characters.' });
  });
});

describe('placeOrder', () => {
  // Ids follow the order of the items: Sencha is 1, Cup is 2, Dragon Well is 3.
  const shop = () =>
    memoryStore([
      item({ name: 'Sencha', priceCents: 18900, stock: 5 }),
      item({ kind: 'teaware', name: 'Cup', priceCents: 22000, stock: 3, photo: 'cup.svg' }),
      item({ name: 'Dragon Well', priceCents: 29000, stock: 0 }),
    ]);

  const totalOf = (db: DatabaseSync, basket: Basket) => orderTotals(priceBasket(basket, listProducts(db))).total;
  const count = (db: DatabaseSync, table: string) =>
    (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

  test('saves the order with its items, the shipping and the total, and takes the stock', () => {
    const db = shop();
    const basket: Basket = [
      { productId: 2, quantity: 3 },
      { productId: 1, quantity: 2 },
    ];
    const items = 3 * 22000 + 2 * 18900;
    assert.equal(totalOf(db, basket), items + shipping.flatCents);

    const result = placeOrder(db, basket, good, items + shipping.flatCents, new Date('2026-12-01T10:00:00Z'));
    assert.ok(result.ok);
    assert.equal(result.order.id, 1);
    assert.match(result.order.token, /^[A-Za-z0-9_-]{22}$/);

    assert.deepEqual(findOrder(db, result.order.token), {
      id: 1,
      token: result.order.token,
      createdAt: '2026-12-01T10:00:00.000Z',
      customer: good,
      country: 'CZ',
      lines: [
        { productId: 2, name: 'Cup', priceCents: 22000, quantity: 3 },
        { productId: 1, name: 'Sencha', priceCents: 18900, quantity: 2 },
      ],
      itemsCents: items,
      shippingCents: shipping.flatCents,
      totalCents: items + shipping.flatCents,
    });
    assert.equal(getProduct(db, 1)?.stock, 3);
    assert.equal(getProduct(db, 2)?.stock, 0);
  });

  test('an order keeps the name and the price of its day', () => {
    const db = shop();
    const basket: Basket = [{ productId: 1, quantity: 1 }];
    const result = placeOrder(db, basket, good, totalOf(db, basket));
    assert.ok(result.ok);
    db.prepare("UPDATE products SET name = 'Sencha Superior', price_cents = 25000 WHERE id = 1").run();
    assert.deepEqual(findOrder(db, result.order.token)?.lines, [
      { productId: 1, name: 'Sencha', priceCents: 18900, quantity: 1 },
    ]);
  });

  test('refuses a basket that is short of stock, and saves nothing', () => {
    const db = shop();
    for (const basket of [
      [{ productId: 1, quantity: 6 }],
      [
        { productId: 1, quantity: 1 },
        { productId: 3, quantity: 1 },
      ],
    ]) {
      assert.deepEqual(placeOrder(db, basket, good, totalOf(db, basket)), { ok: false, reason: 'stock' });
    }
    assert.equal(count(db, 'orders'), 0);
    assert.equal(count(db, 'order_lines'), 0);
    assert.equal(getProduct(db, 1)?.stock, 5);
  });

  test('two orders cannot both take the last cup', () => {
    const db = shop();
    const basket: Basket = [{ productId: 2, quantity: 3 }];
    const total = totalOf(db, basket);
    assert.ok(placeOrder(db, basket, good, total).ok);
    assert.deepEqual(placeOrder(db, basket, good, total), { ok: false, reason: 'stock' });
    assert.equal(count(db, 'orders'), 1);
  });

  test('refuses an empty basket, and one with only items that are gone', () => {
    const db = shop();
    assert.deepEqual(placeOrder(db, [], good, shipping.flatCents), { ok: false, reason: 'empty' });
    assert.deepEqual(placeOrder(db, [{ productId: 99, quantity: 1 }], good, shipping.flatCents), {
      ok: false,
      reason: 'empty',
    });
  });

  test('refuses when the total is not the one the visitor saw, and saves nothing', () => {
    const db = shop();
    const basket: Basket = [{ productId: 1, quantity: 1 }];
    const seen = totalOf(db, basket);
    db.prepare('UPDATE products SET price_cents = 19900 WHERE id = 1').run();
    assert.deepEqual(placeOrder(db, basket, good, seen), { ok: false, reason: 'total' });
    assert.equal(count(db, 'orders'), 0);
    assert.equal(getProduct(db, 1)?.stock, 5);
  });

  test('every order gets its own token', () => {
    const db = shop();
    const basket: Basket = [{ productId: 1, quantity: 1 }];
    const tokens = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const result = placeOrder(db, basket, good, totalOf(db, basket));
      assert.ok(result.ok);
      tokens.add(result.order.token);
    }
    assert.equal(tokens.size, 5);
    assert.equal(findOrder(db, 'A'.repeat(22)), undefined);
  });
});

describe('orders table', () => {
  test('rejects a total that is not items plus shipping', () => {
    const db = memoryStore();
    const insert = (total: number) =>
      db
        .prepare(
          `INSERT INTO orders (token, created_at, name, email, street, city, postal_code, country,
                               items_cents, shipping_cents, total_cents)
           VALUES (?, '2026-12-01T10:00:00.000Z', 'Jana', 'jana@example.cz', 'Korunní 12', 'Praha', '120 00', 'CZ', 1000, 9900, ?)`,
        )
        .run(`token-${total}`.padEnd(22, 'x'), total);
    assert.throws(() => insert(1000), /constraint failed/i);
    insert(10900);
  });
});
