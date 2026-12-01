import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import type { BasketLine } from '../src/basket.ts';
import { openDb } from '../src/db.ts';
import { createPendingOrder, endUnpaid, markPaid } from '../src/orders.ts';
import { addProduct } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { goodAddress, owner, serve, Visitor } from './helpers.ts';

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

/** The rows of the back office order list: number, date, name, total, state. */
function orderRows(html: string): string[][] {
  return [...html.matchAll(/<tr class="order"[\s\S]*?<\/tr>/g)].map(([row]) =>
    [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, '').trim()),
  );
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
