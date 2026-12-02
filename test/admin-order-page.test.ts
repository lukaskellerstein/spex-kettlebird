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
  const id = Number(
    db
      .prepare(
        `INSERT INTO orders (status, name, street, city, postcode, country, email,
                             items_hellers, shipping_hellers, total_hellers, payment_id)
         VALUES ('new', 'Jana Nováková', 'Dlouhá 12', 'Praha', '110 00', 'Czechia', 'jana@example.com',
                 30000, 9900, 39900, 'pay')`,
      )
      .run().lastInsertRowid,
  );
  const line = db.prepare(
    "INSERT INTO order_lines (order_id, product_id, name, price_hellers, quantity) VALUES (?, ?, ?, ?, ?)",
  );
  line.run(id, 1, "Sencha", 10000, 2);
  line.run(id, 2, "Ceramic cup", 10000, 1);
  return id;
}

test("the order page needs a sign-in", async () => {
  await withShop(async (base, _cookie, db) => {
    const id = addOrder(db);
    const res = await fetch(`${base}/admin/orders/${id}`, { redirect: "manual" });
    assert.equal(res.headers.get("location"), "/admin/login");
  });
});

test("the order page shows lines, address, email and total", async () => {
  await withShop(async (base, cookie, db) => {
    const id = addOrder(db);
    const res = await fetch(`${base}/admin/orders/${id}`, { headers: { cookie } });
    assert.equal(res.status, 200);
    const html = await res.text();
    for (const text of ["Sencha", "Ceramic cup", "Jana Nováková", "Dlouhá 12", "Praha", "110 00", "Czechia", "jana@example.com"]) {
      assert.ok(html.includes(text), `missing ${text}`);
    }
    assert.match(html, /399/);
    assert.match(html, />2</);
  });
});

test("an unknown or bad order id answers 404", async () => {
  await withShop(async (base, cookie) => {
    assert.equal((await fetch(`${base}/admin/orders/999`, { headers: { cookie } })).status, 404);
    assert.equal((await fetch(`${base}/admin/orders/abc`, { headers: { cookie } })).status, 404);
  });
});
