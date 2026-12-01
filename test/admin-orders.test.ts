import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import type { BasketLine } from '../src/basket.ts';
import { openDb } from '../src/db.ts';
import { createPendingOrder, endUnpaid, markPaid } from '../src/orders.ts';
import { addProduct } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { csrfOf, goodAddress, owner, serve, Visitor } from './helpers.ts';

type OrderInput = {
  name?: string;
  email?: string;
  at?: string;
  items?: { name: string; price: number; quantity: number }[];
  shipping?: number;
};

/**
 * Saves an order as checkout does, and leaves it pending. Each line gets its own product
 * in the store. Returns the order id.
 */
function pendingOrder(db: DatabaseSync, o: OrderInput = {}): number {
  const items = o.items ?? [{ name: 'Sencha', price: 320, quantity: 2 }];
  const lines: BasketLine[] = items.map((i) => ({
    ...i,
    productId: addProduct(db, { name: i.name, kind: 'green', description: '', price: i.price, stock: 100 }),
    stock: 100,
    lineTotal: i.price * i.quantity,
  }));
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const shipping = o.shipping ?? 99;
  const { id } = createPendingOrder(db, {
    basketId: 'b'.repeat(22),
    address: {
      name: o.name ?? goodAddress.name,
      street: goodAddress.street,
      city: goodAddress.city,
      postalCode: goodAddress.postal_code,
      email: o.email ?? goodAddress.email,
    },
    lines,
    totals: { subtotal, shipping, total: subtotal + shipping },
    provider: 'fake',
  });
  return id;
}

/** A paid order. Returns its number, for example "2026-0001". */
function paidOrder(db: DatabaseSync, o: OrderInput = {}): string {
  const id = pendingOrder(db, o);
  const { number } = markPaid(db, id, new Date(o.at ?? '2026-03-05T13:04:00Z'));
  return number!;
}

/** The text of the cells of each table row with this class. */
function rowsOf(html: string, cls: string): string[][] {
  return [...html.matchAll(new RegExp(`<tr class="${cls}"[\\s\\S]*?</tr>`, 'g'))].map(([row]) =>
    [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, '').trim()),
  );
}

/** The rows of the back office order list: number, date, name, total, state. */
function orderRows(html: string): string[][] {
  return rowsOf(html, 'order');
}

test('the order list shows only paid orders, with number, date, name, total and state', async () => {
  const db = openDb(':memory:');
  const paid = paidOrder(db, { name: 'Petr Malý', at: '2026-03-05T13:04:00Z' });
  pendingOrder(db, { name: 'Čeká Platba' });
  endUnpaid(db, pendingOrder(db, { name: 'Zrušil Platbu' }), 'cancelled');
  endUnpaid(db, pendingOrder(db, { name: 'Selhala Platba' }), 'failed');
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const rows = orderRows(await visitor.page('/admin/orders'));
    assert.deepEqual(rows, [[paid, '5. 3. 2026 14:04', 'Petr Malý', t.price(739), t.admin.orderNew]]);
  } finally {
    await close();
  }
});

test('new orders come first, newest first, and shipped orders follow', async () => {
  const db = openDb(':memory:');
  const a = paidOrder(db, { name: 'A', at: '2026-03-01T10:00:00Z' });
  const b = paidOrder(db, { name: 'B', at: '2026-03-02T10:00:00Z' });
  const c = paidOrder(db, { name: 'C', at: '2026-03-03T10:00:00Z' });
  const d = paidOrder(db, { name: 'D', at: '2026-03-04T10:00:00Z' });
  db.prepare("UPDATE orders SET shipped_at = '2026-03-05T10:00:00.000Z' WHERE number IN (?, ?)").run(b, d);
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const rows = orderRows(await visitor.page('/admin/orders'));
    assert.deepEqual(
      rows.map(([number, , name, , state]) => [number, name, state]),
      [
        [c, 'C', t.admin.orderNew],
        [a, 'A', t.admin.orderNew],
        [d, 'D', t.admin.orderShipped],
        [b, 'B', t.admin.orderShipped],
      ],
    );
  } finally {
    await close();
  }
});

test('the order list escapes the customer name, and an empty list says so', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const empty = await visitor.page('/admin/orders');
    assert.equal(orderRows(empty).length, 0);
    assert.ok(empty.includes(t.admin.noOrders));

    paidOrder(db, { name: '<script>alert(1)</script>' });
    const html = await visitor.page('/admin/orders');
    assert.doesNotMatch(html, /<script>alert/);
    assert.match(html, /&lt;script&gt;/);
  } finally {
    await close();
  }
});

test('the back office header links to the products and the orders', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const html = await (await owner(db, url)).page('/admin');
    assert.match(html, /<a href="\/admin\/orders">/);
    assert.ok(html.includes(t.admin.orders));
  } finally {
    await close();
  }
});

test('the order list needs sign-in', async () => {
  const db = openDb(':memory:');
  paidOrder(db, { name: 'Tajná Zákaznice' });
  const { url, close } = await serve(db);
  try {
    const res = await new Visitor(url).get('/admin/orders');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/sign-in');
    assert.doesNotMatch(await res.text(), /Tajná/);
  } finally {
    await close();
  }
});

/** Two items, so the page has more than one line. */
const twoTeas = [
  { name: 'Sencha', price: 320, quantity: 2 },
  { name: 'Litinová konvice', price: 1290, quantity: 1 },
];

test('the list links each order to its page', async () => {
  const db = openDb(':memory:');
  const number = paidOrder(db);
  const { url, close } = await serve(db);
  try {
    const html = await (await owner(db, url)).page('/admin/orders');
    assert.match(html, new RegExp(`<a href="/admin/orders/${number}">${number}</a>`));
  } finally {
    await close();
  }
});

test('the order page shows each item with amount and price, the shipping, the total and the customer', async () => {
  const db = openDb(':memory:');
  const number = paidOrder(db, { name: 'Petr Malý', email: 'petr@example.cz', items: twoTeas, shipping: 99 });
  const { url, close } = await serve(db);
  try {
    const html = await (await owner(db, url)).page(`/admin/orders/${number}`);
    assert.ok(html.includes(t.admin.orderTitle(number)));
    assert.deepEqual(rowsOf(html, 'item'), [
      ['Sencha', '2', t.price(320), t.price(640)],
      ['Litinová konvice', '1', t.price(1290), t.price(1290)],
    ]);
    assert.deepEqual(rowsOf(html, 'subtotal'), [[t.subtotal, t.price(1930)]]);
    assert.deepEqual(rowsOf(html, 'shipping'), [[t.shipping, t.price(99)]]);
    assert.deepEqual(rowsOf(html, 'total'), [[t.admin.orderTotal, t.price(2029)]]);
    const customer = html.match(/<address>([\s\S]*?)<\/address>/)?.[1] ?? '';
    for (const part of ['Petr Malý', goodAddress.street, goodAddress.postal_code, goodAddress.city, 'petr@example.cz']) {
      assert.ok(customer.includes(part), `customer has ${part}`);
    }
    assert.ok(html.includes(t.admin.orderNew));
  } finally {
    await close();
  }
});

test('a later change to a product does not change the order page', async () => {
  const db = openDb(':memory:');
  const number = paidOrder(db, { items: twoTeas });
  db.prepare("UPDATE products SET name = 'Sencha Premium', price = 999, hidden = 1 WHERE name = 'Sencha'").run();
  const { url, close } = await serve(db);
  try {
    const html = await (await owner(db, url)).page(`/admin/orders/${number}`);
    assert.deepEqual(rowsOf(html, 'item')[0], ['Sencha', '2', t.price(320), t.price(640)]);
    assert.doesNotMatch(html, /Sencha Premium|999/);
  } finally {
    await close();
  }
});

test('an order that is not paid, or does not exist, has no page', async () => {
  const db = openDb(':memory:');
  paidOrder(db);
  pendingOrder(db, { name: 'Čeká Platba' });
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    for (const path of ['/admin/orders/2026-0002', '/admin/orders/1999-0001', '/admin/orders/abc']) {
      const res = await visitor.get(path);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(await res.text(), /Čeká Platba/);
    }
  } finally {
    await close();
  }
});

test('the order page escapes what the customer typed', async () => {
  const db = openDb(':memory:');
  const number = paidOrder(db, { name: '<b>Jana</b>', items: [{ name: '<i>Čaj</i>', price: 100, quantity: 1 }] });
  const { url, close } = await serve(db);
  try {
    const html = await (await owner(db, url)).page(`/admin/orders/${number}`);
    assert.doesNotMatch(html, /<b>Jana|<i>Čaj/);
    assert.match(html, /&lt;b&gt;Jana/);
  } finally {
    await close();
  }
});

function shippedAtOf(db: DatabaseSync, number: string): string | null {
  const value = db.prepare('SELECT shipped_at FROM orders WHERE number = ?').get(number)?.shipped_at;
  return value === null || value === undefined ? null : String(value);
}

/** Presses "Odesláno" on the order page, as a browser does. */
async function pressShipped(visitor: Visitor, number: string): Promise<Response> {
  const page = await visitor.page(`/admin/orders/${number}`);
  return visitor.post(`/admin/orders/${number}/shipped`, { csrf: csrfOf(page) });
}

test('"Odesláno" moves an order from new to shipped and keeps the date', async () => {
  const db = openDb(':memory:');
  const number = paidOrder(db, { name: 'Petr Malý' });
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const before = await visitor.page(`/admin/orders/${number}`);
    assert.match(before, new RegExp(`action="/admin/orders/${number}/shipped"`));
    assert.ok(before.includes(`<button>${t.admin.markShipped}</button>`));

    const start = new Date().toISOString();
    const res = await pressShipped(visitor, number);
    const end = new Date().toISOString();
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), `/admin/orders/${number}`);

    const shippedAt = shippedAtOf(db, number);
    assert.ok(shippedAt && shippedAt >= start && shippedAt <= end, `shipped_at ${shippedAt}`);
    const after = await visitor.page(`/admin/orders/${number}`);
    assert.ok(after.includes(t.admin.orderState(t.admin.orderShipped)));
    assert.ok(after.includes(t.admin.orderShippedAt(t.dateTime(shippedAt))));
    assert.doesNotMatch(after, /\/shipped"/);
  } finally {
    await close();
  }
});

test('"Odesláno" works once: a second try changes nothing', async () => {
  const db = openDb(':memory:');
  const number = paidOrder(db);
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const page = await visitor.page(`/admin/orders/${number}`);
    await visitor.post(`/admin/orders/${number}/shipped`, { csrf: csrfOf(page) });
    const first = shippedAtOf(db, number);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const again = await visitor.post(`/admin/orders/${number}/shipped`, { csrf: csrfOf(page) });
    assert.equal(again.status, 303);
    assert.equal(shippedAtOf(db, number), first);
  } finally {
    await close();
  }
});

test('a shipped order stays in the list, after the new ones', async () => {
  const db = openDb(':memory:');
  const older = paidOrder(db, { name: 'Starší', at: '2026-03-01T10:00:00Z' });
  const newer = paidOrder(db, { name: 'Novější', at: '2026-03-02T10:00:00Z' });
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    await pressShipped(visitor, newer);
    const rows = orderRows(await visitor.page('/admin/orders'));
    assert.deepEqual(
      rows.map(([number, , , , state]) => [number, state]),
      [
        [older, t.admin.orderNew],
        [newer, t.admin.orderShipped],
      ],
    );
  } finally {
    await close();
  }
});

test('"Odesláno" needs sign-in and the CSRF token, and an unknown order answers 404', async () => {
  const db = openDb(':memory:');
  const number = paidOrder(db);
  const { url, close } = await serve(db);
  try {
    const stranger = await new Visitor(url).post(`/admin/orders/${number}/shipped`, { csrf: 'x' });
    assert.equal(stranger.status, 303);
    assert.equal(stranger.headers.get('location'), '/admin/sign-in');

    const visitor = await owner(db, url);
    const noToken = await visitor.post(`/admin/orders/${number}/shipped`, {});
    assert.equal(noToken.status, 403);
    const wrongToken = await visitor.post(`/admin/orders/${number}/shipped`, { csrf: 'wrong' });
    assert.equal(wrongToken.status, 403);
    assert.equal(shippedAtOf(db, number), null);

    const page = await visitor.page(`/admin/orders/${number}`);
    const missing = await visitor.post('/admin/orders/1999-0001/shipped', { csrf: csrfOf(page) });
    assert.equal(missing.status, 404);
  } finally {
    await close();
  }
});

test('the order page needs sign-in', async () => {
  const db = openDb(':memory:');
  const number = paidOrder(db, { name: 'Tajná Zákaznice' });
  const { url, close } = await serve(db);
  try {
    const res = await new Visitor(url).get(`/admin/orders/${number}`);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/sign-in');
    assert.doesNotMatch(await res.text(), /Tajná/);
  } finally {
    await close();
  }
});
