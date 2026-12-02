import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { createUser } from "../src/auth.ts";
import { openDb } from "../src/db.ts";

type Db = ReturnType<typeof openDb>;

function addOrder(db: Db, name: string, total: number, createdAt: string, status = "new") {
  return Number(
    db
      .prepare(
        `INSERT INTO orders (status, name, street, city, postcode, country, email,
                             items_hellers, shipping_hellers, total_hellers, payment_id, created_at)
         VALUES (?, ?, 's', 'c', 'p', 'Czechia', 'e@example.com', ?, 0, ?, 'pay', ?)`,
      )
      .run(status, name, total, total, createdAt).lastInsertRowid,
  );
}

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

test("the order list needs a sign-in", async () => {
  await withShop(async (base) => {
    const res = await fetch(`${base}/admin/orders`, { redirect: "manual" });
    assert.equal(res.headers.get("location"), "/admin/login");
  });
});

test("the list can be filtered to new orders, shipped orders, or all", async () => {
  await withShop(async (base, cookie, db) => {
    addOrder(db, "Fresh Buyer", 10000, "2026-12-01T10:00:00.000Z", "new");
    addOrder(db, "Sent Buyer", 10000, "2026-11-01T10:00:00.000Z", "shipped");
    const get = async (q: string) => (await fetch(`${base}/admin/orders${q}`, { headers: { cookie } })).text();

    const onlyNew = await get("?status=new");
    assert.match(onlyNew, /Fresh Buyer/);
    assert.doesNotMatch(onlyNew, /Sent Buyer/);

    const onlyShipped = await get("?status=shipped");
    assert.match(onlyShipped, /Sent Buyer/);
    assert.doesNotMatch(onlyShipped, /Fresh Buyer/);

    for (const q of ["", "?status=all", "?status=nonsense"]) {
      const all = await get(q);
      assert.match(all, /Fresh Buyer/);
      assert.match(all, /Sent Buyer/);
    }
    assert.match(onlyNew, /href="\/admin\/orders\?status=shipped"/);
  });
});

test("the order list shows number, date, name, total and status, newest first", async () => {
  await withShop(async (base, cookie, db) => {
    const old = addOrder(db, "Old Customer", 10000, "2026-11-01T10:00:00.000Z");
    const recent = addOrder(db, "Recent Customer", 25000, "2026-12-01T10:00:00.000Z", "shipped");
    const html = await (await fetch(`${base}/admin/orders`, { headers: { cookie } })).text();
    assert.ok(html.includes("Recent Customer") && html.indexOf("Recent Customer") < html.indexOf("Old Customer"));
    assert.match(html, new RegExp(`#${recent}\\b`));
    assert.match(html, new RegExp(`#${old}\\b`));
    assert.match(html, /2026-12-01/);
    assert.match(html, /250/);
    assert.match(html, /shipped/);
    assert.match(html, />new</);
  });
});
