import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { addProduct, type NewProduct } from '../src/products.ts';
import { readCheckout } from '../src/checkout.ts';
import { shippingCharge } from '../src/settings.ts';
import { t } from '../src/texts.ts';
import { basketLines, freshDataFile, serve, Visitor } from './helpers.ts';

function item(over: Partial<NewProduct>): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

/** The subtotal, shipping and total rows of a basket or checkout page. */
function totals(html: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const m of html.matchAll(/<tr class="(subtotal|shipping|total)">[\s\S]*?<td class="money">([^<]*)<\/td>/g)) {
    found[m[1]!] = m[2]!;
  }
  return found;
}

/** The block of one form field: label, input and its message. */
function field(html: string, name: string): string {
  return html.match(new RegExp(`<div class="field" id="field-${name}">[\\s\\S]*?</div>`))?.[0] ?? '';
}

const good = { name: 'Jana Nováková', street: 'Dlouhá 12', city: 'Praha', postal_code: '110 00', email: 'jana@example.cz', terms: 'yes' };

async function shopWithBasket(db: DatabaseSync) {
  const sencha = addProduct(db, item({}));
  const pot = addProduct(db, item({ kind: 'teaware', name: 'Litinová konvice', price: 1290, stock: 4 }));
  const app = await serve(db);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/update', { product: String(sencha), size: '100', quantity: '2' });
  await visitor.post('/basket/add', { product: String(pot) });
  return { app, visitor };
}

test('the shipping charge is a setting with the start value 99 Kč', () => {
  const file = freshDataFile();
  const db = openDb(file);
  assert.equal(shippingCharge(db), 99);
  db.prepare('UPDATE settings SET shipping = 120').run();
  db.close();
  assert.equal(shippingCharge(openDb(file)), 120);
});

test('basket and checkout show each line, the subtotal, one shipping charge and the total', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shopWithBasket(db);
  ctx.after(app.close);
  // The flat charge alone: no free-shipping limit (free-shipping.test.ts checks the limit).
  db.prepare('UPDATE settings SET free_shipping_over = NULL').run();

  const expected ={ subtotal: t.price(1930), shipping: t.price(99), total: t.price(2029) };
  const basket = await visitor.page('/basket');
  assert.deepEqual([...basketLines(basket)], [['Sencha', 2], ['Litinová konvice', 1]]);
  assert.deepEqual(totals(basket), expected);

  const checkout = await visitor.page('/checkout');
  const lines = [...checkout.matchAll(/<tr class="line">[\s\S]*?<\/tr>/g)].map(([row]) => row);
  assert.equal(lines.length, 2);
  assert.ok(lines[0]!.includes('Sencha') && lines[0]!.includes(t.price(640)));
  assert.ok(lines[1]!.includes('Litinová konvice') && lines[1]!.includes(t.price(1290)));
  assert.deepEqual(totals(checkout), expected);

  db.prepare('UPDATE settings SET shipping = 0').run();
  assert.deepEqual(totals(await visitor.page('/checkout')), { ...expected, shipping: t.price(0), total: t.price(1930) });
});

test('the basket page leads to checkout only when it has lines', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shopWithBasket(db);
  ctx.after(app.close);
  assert.match(await visitor.page('/basket'), /<a href="\/checkout"[^>]*>/);

  const stranger = new Visitor(app.url);
  assert.doesNotMatch(await stranger.page('/basket'), /href="\/checkout"/);
});

test('checkout asks for name, street and number, city, postal code and email, and no country', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shopWithBasket(db);
  ctx.after(app.close);

  const html = await visitor.page('/checkout');
  assert.match(html, /<form method="post" action="\/checkout"/);
  for (const name of ['name', 'street', 'city', 'postal_code', 'email']) {
    assert.match(field(html, name), new RegExp(`<input [^>]*name="${name}"`), name);
  }
  assert.match(field(html, 'street'), new RegExp(t.checkoutLabels.street));
  const inputs = [...html.matchAll(/<(?:input|select)[^>]*name="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(inputs.filter((n) => n !== 'product' && n !== 'quantity'), [
    'name',
    'street',
    'city',
    'postal_code',
    'email',
    'terms',
  ]);
  assert.doesNotMatch(html, /country|země|zeme|stát/i);
  assert.ok(html.includes(t.shipsOnlyInCzechia));
});

test('a missing or wrong field shows a message next to it and keeps what was typed', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shopWithBasket(db);
  ctx.after(app.close);

  const res = await visitor.post('/checkout', { name: '', street: 'Dlouhá', city: '  ', postal_code: '1100', email: 'jana@' });
  assert.equal(res.status, 422);
  const html = await res.text();
  assert.ok(html.includes(t.checkoutFormHasErrors));
  assert.ok(field(html, 'name').includes(t.checkoutErrors.nameMissing));
  assert.ok(field(html, 'street').includes(t.checkoutErrors.streetNoNumber));
  assert.ok(field(html, 'city').includes(t.checkoutErrors.cityMissing));
  assert.ok(field(html, 'postal_code').includes(t.checkoutErrors.postalCodeWrong));
  assert.ok(field(html, 'email').includes(t.checkoutErrors.emailWrong));
  assert.match(field(html, 'street'), /value="Dlouhá"/);
  assert.match(field(html, 'postal_code'), /value="1100"/);
  assert.match(field(html, 'email'), /value="jana@"/);
  assert.match(field(html, 'email'), /aria-invalid="true"/);

  const partly = await visitor.post('/checkout', { ...good, email: '' });
  const again = await partly.text();
  assert.ok(field(again, 'email').includes(t.checkoutErrors.emailMissing));
  assert.ok(!field(again, 'name').includes('class="error"'));
  assert.match(field(again, 'name'), /value="Jana Nováková"/);
  assert.match(field(again, 'postal_code'), /value="110 00"/);
});

test('typed values are escaped when the form comes back', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shopWithBasket(db);
  ctx.after(app.close);
  const res = await visitor.post('/checkout', { ...good, email: '"><script>x</script>' });
  const html = await res.text();
  assert.ok(!html.includes('<script>x</script>'));
  assert.ok(field(html, 'email').includes('value="&quot;&gt;&lt;script&gt;x&lt;/script&gt;"'));
});

test('the postal code has 5 digits, a space allowed', () => {
  for (const code of ['11000', '110 00', ' 602 00 ']) {
    const { values, errors } = readCheckout(new URLSearchParams({ ...good, postal_code: code }));
    assert.deepEqual(errors, {}, code);
    assert.match(values.postalCode, /^\d{3} \d{2}$/);
  }
  for (const code of ['1100', '110000', 'abcde', '110  00', '11 000', '110-00']) {
    const { errors } = readCheckout(new URLSearchParams({ ...good, postal_code: code }));
    assert.deepEqual(errors, { postalCode: t.checkoutErrors.postalCodeWrong }, code);
  }
});

test('a good form has no errors and keeps the trimmed values', () => {
  const { values, errors } = readCheckout(
    new URLSearchParams({ ...good, name: '  Jana Nováková ', email: ' jana@example.cz ' }),
  );
  assert.deepEqual(errors, {});
  assert.deepEqual(values, {
    name: 'Jana Nováková',
    street: 'Dlouhá 12',
    city: 'Praha',
    postalCode: '110 00',
    email: 'jana@example.cz',
  });
});

test('a very long field is refused', () => {
  const { errors } = readCheckout(new URLSearchParams({ ...good, city: 'P'.repeat(201) }));
  assert.deepEqual(errors, { city: t.checkoutErrors.tooLong });
});

test('an empty basket cannot go to checkout', async (ctx) => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, item({}));
  const app = await serve(db);
  ctx.after(app.close);

  const stranger = new Visitor(app.url);
  for (const res of [await stranger.get('/checkout'), await stranger.post('/checkout', good)]) {
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/basket');
  }

  const visitor = new Visitor(app.url);
  await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  await visitor.post('/basket/remove', { product: String(sencha), size: '100' });
  assert.equal((await visitor.get('/checkout')).headers.get('location'), '/basket');
});
