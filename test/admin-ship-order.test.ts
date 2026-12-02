import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { createUser } from "../src/auth.ts";
import { openDb } from "../src/db.ts";

type Db = ReturnType<typeof openDb>;

async function withShop(fn: (base: string, cookie: string, db: Db) => Promise<void>) {
  const db = openDb(":memory:");
  createUser(db, "owner@example.com", "a long enough password");
  const server = createApp({ db, sessionSecret: "s" });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const login = await fetch(`${base}/admin/login`, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ email: "owner@example.com", password: "a long enough password" }),
    });
    await fn(base, login.headers.get("set-cookie")!.split(";")[0]!, db);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function addOrder(db: Db): number {
  return Number(
    db
      .prepare(
        `INSERT INTO orders (status, name, street, city, postcode, country, email,
                             items_hellers, shipping_hellers, total_hellers, payment_id)
         VALUES ('new', 'Jana', 's', 'c', 'p', 'Czechia', 'jana@example.com', 100, 0, 100, 'pay')`,
      )
      .run().lastInsertRowid,
  );
}

const ship = (base: string, cookie: string, id: number) =>
  fetch(`${base}/admin/orders/${id}/ship`, { method: "POST", headers: { cookie }, redirect: "manual" });

const row = (db: Db, id: number) =>
  db.prepare("SELECT status, shipped_at AS shippedAt FROM orders WHERE id = ?").get(id) as {
    status: string;
    shippedAt: string | null;
  };

test("shipping needs a sign-in and changes nothing without it", async () => {
  await withShop(async (base, _cookie, db) => {
    const id = addOrder(db);
    const res = await ship(base, "", id);
    assert.equal(res.headers.get("location"), "/admin/login");
    assert.deepEqual({ ...row(db, id) }, { status: "new", shippedAt: null });
  });
});

test("shipping sets the status and the date; a second click changes nothing", async () => {
  await withShop(async (base, cookie, db) => {
    const id = addOrder(db);
    const first = await ship(base, cookie, id);
    assert.equal(first.status, 303);
    assert.equal(first.headers.get("location"), `/admin/orders/${id}`);
    const after = row(db, id);
    assert.equal(after.status, "shipped");
    assert.match(after.shippedAt!, /^\d{4}-\d{2}-\d{2}T/);

    // make the stored date recognisable, then click again
    db.prepare("UPDATE orders SET shipped_at = '2026-01-02T03:04:05.000Z' WHERE id = ?").run(id);
    assert.equal((await ship(base, cookie, id)).status, 303);
    assert.deepEqual({ ...row(db, id) }, { status: "shipped", shippedAt: "2026-01-02T03:04:05.000Z" });

    const html = await (await fetch(`${base}/admin/orders/${id}`, { headers: { cookie } })).text();
    assert.match(html, /shipped/);
    assert.match(html, /2026-01-02/);
    assert.doesNotMatch(html, /Mark as shipped/);
  });
});

test("the order page of a new order has the button; an unknown order answers 404", async () => {
  await withShop(async (base, cookie, db) => {
    const id = addOrder(db);
    const html = await (await fetch(`${base}/admin/orders/${id}`, { headers: { cookie } })).text();
    assert.match(html, new RegExp(`action="/admin/orders/${id}/ship"`));
    assert.match(html, /Mark as shipped/);
    assert.equal((await ship(base, cookie, 999)).status, 404);
  });
});
