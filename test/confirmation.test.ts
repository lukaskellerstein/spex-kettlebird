import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { insertProduct } from "../src/products.ts";
import { createFakePayments } from "../src/payment.ts";
import type { Email, MailProvider } from "../src/mail.ts";

const form = {
  name: "Jana Nováková",
  street: "Dlouhá 12",
  city: "Praha",
  postcode: "110 00",
  country: "Czechia",
  email: "jana@example.com",
};

function recorder(): MailProvider & { sent: Email[] } {
  const sent: Email[] = [];
  return {
    sent,
    async send(email) {
      sent.push(email);
    },
  };
}

async function setup() {
  const db = openDb(":memory:");
  const a = insertProduct(db, { kind: "green", photo: "x.svg", text: "t", priceHellers: 10000, slug: "a", name: "Tea A", stock: 5 });
  const b = insertProduct(db, { kind: "black", photo: "x.svg", text: "t", priceHellers: 25050, slug: "b", name: "Tea B", stock: 5 });
  const mail = recorder();
  const server = createApp({ db, payments: createFakePayments(), mail });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const add = async (product: number, quantity: number, cookie?: string) => {
    const r = await fetch(`${url}/basket/add`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) },
      body: `product=${product}&quantity=${quantity}`,
    });
    return cookie ?? r.headers.get("set-cookie")!.split(";")[0]!;
  };
  const checkout = (cookie: string, token?: string) =>
    fetch(`${url}/checkout`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie },
      body: new URLSearchParams({ ...form, ...(token ? { payment_token: token } : {}) }).toString(),
    });
  return { server, mail, a, b, add, checkout };
}

const plain = (s: string) => s.replace(/\s/g, " ");

test("a paid order sends one email to the customer with number, lines, total and address", async () => {
  const { server, mail, a, b, add, checkout } = await setup();
  try {
    const cookie = await add(a, 2);
    await add(b, 1, cookie);
    const res = await checkout(cookie);
    assert.equal(res.status, 303);
    const orderId = Number(/\/order\/(\d+)\/done/.exec(res.headers.get("location")!)![1]);

    assert.equal(mail.sent.length, 1);
    const email = mail.sent[0]!;
    assert.equal(email.to, "jana@example.com");
    const body = plain(email.body);
    assert.ok(email.subject.includes(String(orderId)));
    assert.ok(body.includes(`order number is ${orderId}`));
    assert.ok(body.includes("2 x Tea A (100 g), 100 Kč each = 200 Kč"));
    assert.ok(body.includes("1 x Tea B (100 g), 250,50 Kč each = 250,50 Kč"));
    // items 450,50 + shipping 99 = 549,50
    assert.ok(body.includes("Total: 549,50 Kč"));
    for (const part of ["Jana Nováková", "Dlouhá 12", "110 00 Praha", "Czechia"]) {
      assert.ok(body.includes(part), `missing ${part}`);
    }
  } finally {
    server.close();
  }
});

test("a failed payment sends no email", async () => {
  const { server, mail, a, add, checkout } = await setup();
  try {
    const cookie = await add(a, 1);
    const res = await checkout(cookie, "fail");
    assert.equal(res.status, 402);
    assert.equal(mail.sent.length, 0);
  } finally {
    server.close();
  }
});
