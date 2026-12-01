import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { priceBasket } from '../../src/basket.ts';
import {
  canCheckout,
  findOrder,
  isToken,
  newToken,
  orderTokenForKey,
  placeOrder,
  readDetails,
  totalsOf,
  type Details,
} from '../../src/checkout.ts';
import { SHOP } from '../../src/config.ts';
import { productId, setStock, stockOf, testDatabase } from './helpers.ts';

const GOOD: Record<string, string> = {
  name: 'Jana Nováková',
  email: 'jana.novakova@example.cz',
  street: 'Lipová 12',
  city: 'Praha 2',
  postalCode: '120 00',
};

const read = (fields: Record<string, string>) => readDetails(new URLSearchParams(fields));
const errorsOf = (fields: Record<string, string>) => read({ ...GOOD, ...fields }).errors;

describe('readDetails', () => {
  test('takes a full Czech address, with no errors', () => {
    const { details, errors } = read(GOOD);
    assert.deepEqual(errors, {});
    assert.deepEqual(details, GOOD);
  });

  test('cleans the text: spaces at the ends, double spaces, line breaks', () => {
    const { details, errors } = read({
      ...GOOD,
      name: '  Jana \t Nováková ',
      street: 'Lipová\r\n12',
      city: ' Praha  2 ',
    });
    assert.deepEqual(errors, {});
    assert.equal(details.name, 'Jana Nováková');
    assert.equal(details.street, 'Lipová 12');
    assert.equal(details.city, 'Praha 2');
  });

  test('writes the postal code as "120 00", also when it comes with no space', () => {
    assert.equal(read({ ...GOOD, postalCode: '12000' }).details.postalCode, '120 00');
    assert.equal(read({ ...GOOD, postalCode: ' 120 00 ' }).details.postalCode, '120 00');
  });

  test('needs every field', () => {
    const { errors } = read({});
    assert.deepEqual(Object.keys(errors).sort(), ['city', 'email', 'name', 'postalCode', 'street']);
    assert.equal(errors.name, 'Write your name.');
    assert.equal(read({ ...GOOD, name: '   ' }).errors.name, 'Write your name.');
  });

  test('checks only the form of the email', () => {
    for (const email of ['jana', 'jana@', '@example.cz', 'jana@localhost', 'jana novakova@example.cz', 'jana@exa_mple.cz']) {
      assert.match(errorsOf({ email }).email ?? '', /not an email address/, email);
    }
    for (const email of ['j@example.cz', 'jana.novakova+tea@mail.example.com', 'JANA@EXAMPLE.CZ']) {
      assert.equal(errorsOf({ email }).email, undefined, email);
    }
  });

  test('takes only a Czech postal code', () => {
    assert.match(errorsOf({ postalCode: '1200' }).postalCode ?? '', /5 digits/);
    assert.match(errorsOf({ postalCode: '120-00' }).postalCode ?? '', /5 digits/);
    assert.match(errorsOf({ postalCode: 'SW1A 1AA' }).postalCode ?? '', /5 digits/);
    // Bratislava, Slovakia: outside the country.
    assert.match(errorsOf({ postalCode: '811 01' }).postalCode ?? '', /We ship only inside Czechia/);
    assert.match(errorsOf({ postalCode: '010 01' }).postalCode ?? '', /We ship only inside Czechia/);
    for (const postalCode of ['100 00', '602 00', '779 00']) {
      assert.equal(errorsOf({ postalCode }).postalCode, undefined, postalCode);
    }
  });

  test('needs a house number in the street', () => {
    assert.match(errorsOf({ street: 'Lipová' }).street ?? '', /house number/);
    assert.equal(errorsOf({ street: 'Dolní Lhota 25' }).street, undefined);
  });

  test('refuses a text that is too long', () => {
    assert.match(errorsOf({ name: 'x'.repeat(101) }).name ?? '', /100 characters/);
    assert.match(errorsOf({ city: 'x'.repeat(101) }).city ?? '', /100 characters/);
    assert.match(errorsOf({ street: `${'x'.repeat(100)} 1` }).street ?? '', /100 characters/);
    assert.match(errorsOf({ email: `${'x'.repeat(250)}@example.cz` }).email ?? '', /not an email/);
  });
});

describe('canCheckout and totalsOf', () => {
  test('a basket with every line in stock can go to the checkout', () => {
    const db = testDatabase();
    assert.equal(canCheckout(priceBasket(db, new Map([[productId(db, 'sencha'), 2]]))), true);
  });

  test('an empty basket cannot', () => {
    assert.equal(canCheckout(priceBasket(testDatabase(), new Map())), false);
  });

  test('a line that is out of stock now, or above the stock of now, stops it', () => {
    const db = testDatabase();
    const sencha = productId(db, 'sencha');
    const assam = productId(db, 'assam');
    setStock(db, 'assam', 3);
    assert.equal(canCheckout(priceBasket(db, new Map([[productId(db, 'gunpowder'), 1]]))), false);
    assert.equal(canCheckout(priceBasket(db, new Map([[sencha, 1], [assam, 4]]))), false);
    assert.equal(canCheckout(priceBasket(db, new Map([[sencha, 1], [assam, 3]]))), true);
  });

  test('adds one flat shipping charge to the whole order', () => {
    const db = testDatabase();
    const one = totalsOf(priceBasket(db, new Map([[productId(db, 'sencha'), 1]])));
    const many = totalsOf(
      priceBasket(db, new Map([[productId(db, 'sencha'), 5], [productId(db, 'cast-iron-teapot'), 2]])),
    );
    assert.equal(one.shippingCents, SHOP.shippingCents);
    assert.equal(many.shippingCents, SHOP.shippingCents);
    assert.equal(one.totalCents, 18900 + SHOP.shippingCents);
    assert.equal(many.totalCents, 5 * 18900 + 2 * 149000 + SHOP.shippingCents);
  });
});

describe('placeOrder', () => {
  const details: Details = {
    name: 'Jana Nováková',
    email: 'jana.novakova@example.cz',
    street: 'Lipová 12',
    city: 'Praha 2',
    postalCode: '120 00',
  };

  /** A test database, a basket of 2 Sencha and 1 cast-iron teapot, and its total. */
  function setup() {
    const db = testDatabase();
    const basket = new Map([
      [productId(db, 'sencha'), 2],
      [productId(db, 'cast-iron-teapot'), 1],
    ]);
    const seenTotalCents = totalsOf(priceBasket(db, basket)).totalCents;
    return { db, basket, seenTotalCents };
  }

  const orderCount = (db: ReturnType<typeof testDatabase>) =>
    (db.prepare('SELECT count(*) AS n FROM orders').get() as { n: number }).n;

  test('saves the order with its lines, the shipping charge and the total', () => {
    const { db, basket, seenTotalCents } = setup();
    const result = placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    assert.ok(result.ok);
    assert.ok(isToken(result.token));

    const order = findOrder(db, result.token);
    assert.ok(order);
    assert.deepEqual(
      { ...order, id: undefined, placedAt: undefined },
      {
        id: undefined,
        placedAt: undefined,
        ...details,
        country: 'CZ',
        itemsCents: 2 * 18900 + 149000,
        shippingCents: SHOP.shippingCents,
        totalCents: 2 * 18900 + 149000 + SHOP.shippingCents,
        lines: [
          { name: 'Sencha', priceCents: 18900, quantity: 2, totalCents: 37800 },
          { name: 'Cast-iron teapot', priceCents: 149000, quantity: 1, totalCents: 149000 },
        ],
      },
    );
    assert.match(order.placedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  test('takes the ordered products from the stock', () => {
    const { db, basket, seenTotalCents } = setup();
    placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    assert.equal(stockOf(db, 'sencha'), 30 - 2);
    assert.equal(stockOf(db, 'cast-iron-teapot'), 4 - 1);
  });

  test('keeps the name and price of the time of the order', () => {
    const { db, basket, seenTotalCents } = setup();
    const result = placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    assert.ok(result.ok);
    db.prepare("UPDATE products SET name = 'Sencha Deluxe', price_cents = 99900 WHERE slug = 'sencha'").run();
    assert.deepEqual(findOrder(db, result.token)?.lines[0], {
      name: 'Sencha',
      priceCents: 18900,
      quantity: 2,
      totalCents: 37800,
    });
  });

  test('the same form key gives the same order, not a second one', () => {
    const { db, basket, seenTotalCents } = setup();
    const formKey = newToken();
    const first = placeOrder(db, basket, details, { formKey, seenTotalCents });
    const second = placeOrder(db, basket, details, { formKey, seenTotalCents });
    assert.deepEqual(second, first);
    assert.equal(orderTokenForKey(db, formKey), first.ok ? first.token : '');
    assert.equal(orderCount(db), 1);
    assert.equal(stockOf(db, 'sencha'), 30 - 2);
  });

  test('two orders get different numbers and different page links', () => {
    const { db, basket, seenTotalCents } = setup();
    const a = placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    const b = placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    assert.ok(a.ok && b.ok);
    assert.notEqual(a.token, b.token);
    assert.notEqual(findOrder(db, a.token)?.id, findOrder(db, b.token)?.id);
  });

  test('refuses a line that is out of stock now, and saves nothing', () => {
    const { db, basket, seenTotalCents } = setup();
    setStock(db, 'sencha', 0);
    const result = placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.reason, 'stock');
    assert.equal(orderCount(db), 0);
    assert.equal(stockOf(db, 'cast-iron-teapot'), 4);
  });

  test('refuses a line above the stock of now', () => {
    const { db, basket, seenTotalCents } = setup();
    setStock(db, 'sencha', 1);
    const result = placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    assert.equal(!result.ok && result.reason, 'stock');
    assert.equal(orderCount(db), 0);
  });

  test('the last teapot goes to one order only', () => {
    const { db } = setup();
    setStock(db, 'cast-iron-teapot', 1);
    const basket = new Map([[productId(db, 'cast-iron-teapot'), 1]]);
    const seenTotalCents = totalsOf(priceBasket(db, basket)).totalCents;
    const first = placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    const second = placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    assert.equal(first.ok, true);
    assert.equal(!second.ok && second.reason, 'stock');
    assert.equal(stockOf(db, 'cast-iron-teapot'), 0);
  });

  test('refuses an empty basket', () => {
    const db = testDatabase();
    const result = placeOrder(db, new Map([[9999, 1]]), details, { formKey: newToken(), seenTotalCents: 0 });
    assert.equal(!result.ok && result.reason, 'empty');
    assert.equal(orderCount(db), 0);
  });

  test('refuses a total that is not the one the visitor saw', () => {
    const { db, basket, seenTotalCents } = setup();
    db.prepare("UPDATE products SET price_cents = 20000 WHERE slug = 'sencha'").run();
    const result = placeOrder(db, basket, details, { formKey: newToken(), seenTotalCents });
    assert.equal(!result.ok && result.reason, 'total');
    assert.equal(!result.ok && totalsOf(result.basket).totalCents, seenTotalCents + 2 * 1100);
    assert.equal(orderCount(db), 0);
  });
});

describe('findOrder', () => {
  test('gives nothing for an unknown link', () => {
    assert.equal(findOrder(testDatabase(), newToken()), undefined);
  });
});

describe('newToken and isToken', () => {
  test('make a new random 22-character text each time', () => {
    const a = newToken();
    assert.ok(isToken(a));
    assert.notEqual(a, newToken());
    assert.equal(isToken('short'), false);
    assert.equal(isToken(`${a.slice(0, 21)}/`), false);
  });
});
