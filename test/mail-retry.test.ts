import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { insertProduct } from "../src/products.ts";
import { createFakePayments } from "../src/payment.ts";
import { sendPending } from "../src/outbox.ts";
import type { Email, MailProvider } from "../src/mail.ts";

const form = {
  name: "Jana Nováková",
  street: "Dlouhá 12",
  city: "Praha",
  postcode: "110 00",
  country: "Czechia",
  email: "jana@example.com",
};

/** A mail fake that fails for the first `failures` sends, then works. */
function flaky(failures: number): MailProvider & { sent: Email[]; tries: number } {
  const m = {
    sent: [] as Email[],
    tries: 0,
    async send(email: Email) {
      m.tries += 1;
      if (m.tries <= failures) throw new Error("mail server is down");
      m.sent.push(email);
    },
  };
  return m;
}

test("when mail fails the order stays, and the email is sent once the queue runs again", async () => {
  const db = openDb(":memory:");
  const id = insertProduct(db, { kind: "green", photo: "x.svg", text: "t", priceHellers: 10000, slug: "a", name: "Tea A", stock: 5 });
  const mail = flaky(1);
  const server = createApp({ db, payments: createFakePayments(), mail });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const log = console.error;
  console.error = () => {};
  try {
    const add = await fetch(`${url}/basket/add`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `product=${id}&quantity=1`,
    });
    const cookie = add.headers.get("set-cookie")!.split(";")[0]!;
    const res = await fetch(`${url}/checkout`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie },
      body: new URLSearchParams(form).toString(),
    });

    // the send failed, yet the customer got the done page and the order is saved
    assert.equal(res.status, 303);
    assert.match(res.headers.get("location")!, /^\/order\/\d+\/done$/);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number }).n, 1);
    assert.equal(mail.sent.length, 0);
    const waiting = db.prepare("SELECT attempts, last_error AS err FROM outbox WHERE sent_at IS NULL").all() as {
      attempts: number;
      err: string;
    }[];
    assert.equal(waiting.length, 1);
    assert.equal(waiting[0]!.attempts, 1);
    assert.match(waiting[0]!.err, /down/);

    // the queue runs again and now it works
    assert.deepEqual(await sendPending(db, mail), { sent: 1, failed: 0 });
    assert.equal(mail.sent.length, 1);
    assert.equal(mail.sent[0]!.to, "jana@example.com");

    // a sent email is not sent twice
    assert.deepEqual(await sendPending(db, mail), { sent: 0, failed: 0 });
    assert.equal(mail.sent.length, 1);
  } finally {
    console.error = log;
    server.close();
  }
});

test("the queue keeps trying while mail keeps failing", async () => {
  const db = openDb(":memory:");
  db.exec(
    `INSERT INTO orders (name, street, city, postcode, country, email, items_hellers, shipping_hellers, total_hellers, payment_id)
     VALUES ('A', 'S', 'C', '1', 'Czechia', 'a@example.com', 100, 9900, 10000, 'fake-1');
     INSERT INTO outbox (order_id) VALUES (1);`,
  );
  const mail = flaky(2);
  const log = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await sendPending(db, mail), { sent: 0, failed: 1 });
    assert.deepEqual(await sendPending(db, mail), { sent: 0, failed: 1 });
    assert.deepEqual(await sendPending(db, mail), { sent: 1, failed: 0 });
  } finally {
    console.error = log;
  }
});
