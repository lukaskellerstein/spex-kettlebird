import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, ADMIN_PASSWORD, loggedIn, makeTestApp } from "./helpers.ts";
import { createUser, Gate, hashPassword, setPassword, verifyPassword } from "../src/auth.ts";
import { getOrder } from "../src/orders.ts";
import { flushOutbox } from "../src/email/outbox.ts";

const PASSWORD = ADMIN_PASSWORD;

test("passwords are hashed with scrypt and checked", async () => {
  const h = await hashPassword("tea-for-two-please");
  assert.match(h, /^scrypt\$/);
  assert.ok(await verifyPassword("tea-for-two-please", h));
  assert.ok(!(await verifyPassword("tea-for-three", h)));
  assert.ok(!(await verifyPassword("x", "garbage")));
});

test("a password check does not stop the server meanwhile", async () => {
  const h = await hashPassword("tea-for-two-please");
  let ticks = 0;
  const timer = setInterval(() => ticks++, 1);
  try {
    assert.ok(await verifyPassword("tea-for-two-please", h));
  } finally {
    clearInterval(timer);
  }
  assert.ok(ticks > 0, "timers ran while scrypt worked");
});

test("the gate runs a few jobs at once and says when the line is full", async () => {
  const gate = new Gate(2, 1);
  let running = 0;
  let most = 0;
  const finish: (() => void)[] = [];
  const job = () =>
    gate.run(async () => {
      running++;
      most = Math.max(most, running);
      await new Promise<void>((resolve) => finish.push(resolve));
      running--;
    });
  const jobs = [job(), job()];
  assert.equal(gate.full, false, "two run, nobody waits");
  jobs.push(job());
  assert.equal(gate.full, true, "two run, one waits");
  // Finish the jobs one by one. The third one starts when the first one ends.
  for (let i = 0; i < 3; i++) {
    while (finish.length === 0) await new Promise((r) => setImmediate(r));
    finish.shift()!();
  }
  await Promise.all(jobs);
  assert.equal(most, 2);
  assert.equal(gate.full, false);
});

test("back office pages need a login", async () => {
  const t = makeTestApp();
  const c = t.client();
  for (const path of ["/admin", "/admin/orders/1", "/admin/account"]) {
    const res = await c.get(path);
    assert.equal(res.status, 303, path);
    assert.match(res.headers.get("location")!, /^\/admin\/login\?next=/);
  }
  assert.equal((await c.post("/admin/orders/1/ship")).status, 403);
});

test("wrong password fails; right one logs in and returns to the page", async () => {
  const t = makeTestApp();
  await createUser(t.db, { email: "mia@kettlebird.test", name: "Mia", password: PASSWORD }, new Date());
  const c = t.client();
  const bad = await c.post("/admin/login", { email: "mia@kettlebird.test", password: "nope nope nope" });
  assert.equal(bad.status, 401);
  assert.match(await bad.text(), /email or the password is wrong/);
  const unknown = await c.post("/admin/login", { email: "who@x.test", password: PASSWORD });
  assert.equal(unknown.status, 401);

  const ok = await c.post("/admin/login?next=%2Fadmin%2Faccount", { email: "MIA@kettlebird.test", password: PASSWORD });
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get("location"), "/admin/account");
  const cookie = ok.headers.getSetCookie().find((s) => s.startsWith("kb_admin="))!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(await c.page("/admin/account"), /Change your password/);

  // An outside "next" is ignored.
  const c2 = t.client();
  const evil = await c2.post("/admin/login?next=https%3A%2F%2Fevil.example", { email: "mia@kettlebird.test", password: PASSWORD });
  assert.equal(evil.headers.get("location"), "/admin");
});

test("a back office form without the CSRF token is refused", async () => {
  const t = makeTestApp();
  const { c, csrf } = await loggedIn(t);
  assert.equal((await c.post("/admin/logout")).status, 403);
  assert.equal((await c.post("/admin/logout", { _csrf: "wrong" })).status, 403);
  assert.equal((await c.post("/admin/logout", { _csrf: csrf })).status, 303);
  assert.equal((await c.get("/admin")).status, 303, "logged out");
});

test("too many failed logins from one address are blocked", async () => {
  const t = makeTestApp();
  await createUser(t.db, { email: "mia@kettlebird.test", name: "Mia", password: PASSWORD }, new Date());
  const c = t.client();
  for (let i = 0; i < 8; i++) await c.post("/admin/login", { email: "mia@kettlebird.test", password: `guess-${i}-guess` });
  const blocked = await c.post("/admin/login", { email: "mia@kettlebird.test", password: PASSWORD });
  assert.equal(blocked.status, 429, "even the right password waits");
  const other = t.client();
  other.ip = "10.0.0.99";
  assert.equal((await other.post("/admin/login", { email: "mia@kettlebird.test", password: PASSWORD })).status, 303);
});

test("failed logins that run at the same time all count", async () => {
  const t = makeTestApp();
  await createUser(t.db, { email: "mia@kettlebird.test", name: "Mia", password: PASSWORD }, new Date());
  const c = t.client();
  const tries = Array.from({ length: 12 }, (_, i) => c.post("/admin/login", { email: "mia@kettlebird.test", password: `guess-${i}-guess` }));
  const statuses = (await Promise.all(tries)).map((r) => r.status);
  assert.equal(statuses.filter((s) => s === 401).length, 8);
  assert.equal(statuses.filter((s) => s === 429).length, 4);
});

test("too many logins at the same time: the rest must try again later", async () => {
  const t = makeTestApp();
  await createUser(t.db, { email: "mia@kettlebird.test", name: "Mia", password: PASSWORD }, new Date());
  // 2 checks run and 20 wait. Each try comes from its own address, so the per-address limit does not stop it.
  const tries = Array.from({ length: 23 }, (_, i) => {
    const c = t.client();
    c.ip = `10.0.1.${i}`;
    return c.post("/admin/login", { email: "mia@kettlebird.test", password: `guess-${i}-guess` });
  });
  const responses = await Promise.all(tries);
  const statuses = responses.map((r) => r.status);
  assert.equal(statuses.filter((s) => s === 401).length, 22);
  const busy = responses.find((r) => r.status === 503)!;
  assert.match(await busy.text(), /Too many logins at the same time/);

  const c = t.client();
  assert.equal((await c.post("/admin/login", { email: "mia@kettlebird.test", password: PASSWORD })).status, 303, "free again");
});

test("change password, and a reset logs out every session", async () => {
  const t = makeTestApp();
  const { c, csrf } = await loggedIn(t);
  const mismatch = await c.post("/admin/account/password", { _csrf: csrf, current: PASSWORD, next: "new-password-1", repeat: "new-password-2" });
  assert.equal(mismatch.status, 422);
  const wrong = await c.post("/admin/account/password", { _csrf: csrf, current: "bad", next: "new-password-1", repeat: "new-password-1" });
  assert.equal(wrong.status, 422);
  const ok = await c.post("/admin/account/password", { _csrf: csrf, current: PASSWORD, next: "new-password-1", repeat: "new-password-1" });
  assert.equal(ok.status, 303);

  assert.ok(await setPassword(t.db, "mia@kettlebird.test", "reset-by-cli-1"));
  assert.equal((await c.get("/admin")).status, 303, "the old session is gone");
});

test("sessions end after 14 days", async () => {
  const t = makeTestApp();
  const { c } = await loggedIn(t);
  t.advanceMinutes(15 * 24 * 60);
  assert.equal((await c.get("/admin")).status, 303);
});

async function paidOrder(t: ReturnType<typeof makeTestApp>) {
  const pot = addProduct(t.db, { name: "Teapot", priceCents: 3000, stock: 5 });
  const shopper = t.client();
  await shopper.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  const res = await shopper.post("/checkout", {
    name: "Ada Brew",
    email: "ada@example.com",
    addressLine1: "1 Leaf Lane",
    postalCode: "123",
    city: "Teaton",
    note: "Leave at the door",
  });
  const pay = new URL(res.headers.get("location")!).pathname;
  await shopper.post(`${pay}/pay`);
  const row = t.db.prepare("SELECT id FROM orders ORDER BY id DESC").get() as { id: number };
  return row.id;
}

test("orders: a paid order is New; mark shipped moves it to Shipped", async () => {
  const t = makeTestApp();
  const id = await paidOrder(t);
  // One more order that is never paid.
  const cup = addProduct(t.db, { name: "Cup", stock: 5 });
  const shopper = t.client();
  await shopper.post("/basket/add", { variant: cup.variantIds[0]!, quantity: 1 });
  await shopper.post("/checkout", { name: "Bo", email: "bo@example.com", addressLine1: "2 Road", postalCode: "1", city: "X" });

  const { c, csrf } = await loggedIn(t);
  const fresh = await c.page("/admin");
  assert.match(fresh, /New \(1\)/);
  assert.match(fresh, /Waiting for payment \(1\)/);
  assert.match(fresh, /Ada Brew/);
  assert.doesNotMatch(fresh, />Bo</, "unpaid orders are not in New");

  const detail = await c.page(`/admin/orders/${id}`);
  assert.match(detail, /1 Leaf Lane/);
  assert.match(detail, /Leave at the door/);
  assert.match(detail, /Mark as shipped/);
  assert.match(detail, /confirmed → ada@example.com/);

  const res = await c.post(`/admin/orders/${id}/ship`, { _csrf: csrf });
  assert.equal(res.status, 303);
  assert.equal(getOrder(t.db, id)!.status, "shipped");
  assert.match(await c.page("/admin"), /New \(0\)/);
  assert.match(await c.page("/admin?status=shipped"), /Ada Brew/);

  // Shipping twice is refused.
  assert.equal((await c.post(`/admin/orders/${id}/ship`, { _csrf: csrf })).status, 409);
  assert.equal((await c.get("/admin/orders/9999")).status, 404);
});

test("mark shipped emails the customer once, unless the box is unticked", async () => {
  const t = makeTestApp();
  const id = await paidOrder(t);
  await flushOutbox(t.deps);
  t.mail.sent.length = 0;

  const { c, csrf } = await loggedIn(t);
  assert.match(await c.page(`/admin/orders/${id}`), /name="email" value="1" checked> Email the customer that it is on its way/);
  const res = await c.post(`/admin/orders/${id}/ship`, { _csrf: csrf, email: "1" });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), `/admin/orders/${id}?msg=shipped-emailed`);
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);
  const mail = t.mail.sent[0]!;
  const order = getOrder(t.db, id)!;
  assert.equal(mail.to, "ada@example.com");
  assert.match(mail.subject, new RegExp(`order ${order.number} is on its way`));
  assert.match(mail.text, /Hello Ada Brew/);
  assert.match(mail.text, /1 x Teapot/);
  assert.match(mail.text, /1 Leaf Lane/);
  assert.ok(mail.text.includes(`http://shop.test/order/${order.token}`));
  const detail = await c.page(`/admin/orders/${id}?msg=shipped-emailed`);
  assert.match(detail, /The customer gets an email/);
  assert.match(detail, /is on its way → ada@example.com: <strong>sent<\/strong>/);

  // A second press is refused and sends nothing more.
  assert.equal((await c.post(`/admin/orders/${id}/ship`, { _csrf: csrf, email: "1" })).status, 409);
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);

  // Box unticked: the order ships, and no email goes out.
  const quiet = await paidOrder(t);
  await flushOutbox(t.deps);
  t.mail.sent.length = 0;
  const res2 = await c.post(`/admin/orders/${quiet}/ship`, { _csrf: csrf });
  assert.equal(res2.headers.get("location"), `/admin/orders/${quiet}?msg=shipped`);
  assert.equal(getOrder(t.db, quiet)!.status, "shipped");
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 0);
});

test("a tracking number from Mark as shipped shows in the email, on the order page, and in the back office", async () => {
  const t = makeTestApp();
  const id = await paidOrder(t);
  await flushOutbox(t.deps);
  t.mail.sent.length = 0;
  const { c, csrf } = await loggedIn(t);
  assert.match(await c.page(`/admin/orders/${id}`), /<input type="text" id="tracking" name="tracking" value="" maxlength="300"/);

  const res = await c.post(`/admin/orders/${id}/ship`, { _csrf: csrf, email: "1", tracking: "  Z 123\n4567   890 " });
  assert.equal(res.status, 303);
  const order = getOrder(t.db, id)!;
  assert.equal(order.tracking, "Z 123 4567 890", "on one line");
  await flushOutbox(t.deps);
  assert.match(t.mail.sent[0]!.text, /on its way to you\.\n\nYour tracking number: Z 123 4567 890\n\n {2}1 x Teapot/);
  const page = await t.client().page(`/order/${order.token}`);
  assert.match(page, /Your order is on its way\. Your tracking number: <strong class="tracking">Z 123 4567 890<\/strong>/);
  assert.match(await c.page(`/admin/orders/${id}`), /<dt>Tracking<\/dt><dd><strong class="tracking">Z 123 4567 890<\/strong><\/dd>/);
});

test("tracking: a web link is a link, other text is not, no tracking shows nothing, too long is refused", async () => {
  const t = makeTestApp();
  const { c, csrf } = await loggedIn(t);
  const ship = async (tracking: string) => {
    const id = await paidOrder(t);
    await flushOutbox(t.deps);
    t.mail.sent.length = 0;
    const res = await c.post(`/admin/orders/${id}/ship`, { _csrf: csrf, email: "1", tracking });
    await flushOutbox(t.deps);
    const order = getOrder(t.db, id)!;
    return { res, order, mail: t.mail.sent[0]?.text ?? "", admin: await c.page(`/admin/orders/${id}`), customer: await t.client().page(`/order/${order.token}`) };
  };

  const link = "https://tracking.example.cz/?id=Z1234567890&lang=cs";
  const linked = await ship(link);
  assert.match(linked.mail, /on its way to you\.\n\nFollow your parcel here:\nhttps:\/\/tracking\.example\.cz\/\?id=Z1234567890&lang=cs\n\n/);
  assert.match(
    linked.customer,
    /Your order is on its way\. <a class="tracking" href="https:\/\/tracking\.example\.cz\/\?id=Z1234567890&amp;lang=cs" target="_blank" rel="noopener noreferrer">Follow your parcel<\/a>/,
  );
  assert.match(linked.admin, /rel="noopener noreferrer">https:\/\/tracking\.example\.cz\/\?id=Z1234567890&amp;lang=cs<\/a>/);

  // Only http and https become links.
  const script = await ship("javascript:alert(1)");
  assert.doesNotMatch(script.admin + script.customer, /href="javascript/);
  assert.match(script.customer, /<strong class="tracking">javascript:alert\(1\)<\/strong>/);

  const none = await ship("   ");
  assert.equal(none.order.tracking, "");
  assert.match(none.mail, /on its way to you\.\n\n {2}1 x Teapot/);
  assert.doesNotMatch(none.mail, /tracking|parcel/i);
  assert.match(none.customer, /Your order is on its way\.<\/p>/);
  assert.doesNotMatch(none.admin, /<dt>Tracking/);

  // Longer than the form allows: refused, the order still waits, and the form keeps what was typed.
  const id = await paidOrder(t);
  const long = "Z".repeat(301);
  const res = await c.post(`/admin/orders/${id}/ship`, { _csrf: csrf, tracking: long });
  assert.equal(res.status, 422);
  const page = await res.text();
  assert.match(page, /The tracking number or link is too long\. It can have at most 300 characters\./);
  assert.ok(page.includes(`value="${long}"`));
  assert.match(page, /name="email" value="1"> Email the customer/, "the email box stays unticked");
  assert.equal(getOrder(t.db, id)!.status, "paid");
});

test("tracking on a shipped order: add it later, change it, remove it; the email is optional", async () => {
  const t = makeTestApp();
  const id = await paidOrder(t);
  const { c, csrf } = await loggedIn(t);
  await c.post(`/admin/orders/${id}/ship`, { _csrf: csrf, email: "1" });
  await flushOutbox(t.deps);
  t.mail.sent.length = 0;
  const order = getOrder(t.db, id)!;
  const customerPage = () => t.client().page(`/order/${order.token}`);
  const save = (fields: Record<string, string>) => c.post(`/admin/orders/${id}/tracking`, { _csrf: csrf, ...fields });

  // Shipped without tracking: the form is there, empty, and the email box is ticked.
  const before = await c.page(`/admin/orders/${id}`);
  assert.match(before, /<form method="post" action="\/admin\/orders\/\d+\/tracking" class="panel">/);
  assert.match(before, /<h2>Add tracking<\/h2>/);
  assert.match(before, /<input type="text" id="tracking" name="tracking" value="" maxlength="300"/);
  assert.match(before, /name="email" value="1" checked> Email the customer the new tracking/);
  assert.doesNotMatch(before, /Mark as shipped/);

  // Add it later, with an email.
  let res = await save({ email: "1", tracking: " Z 111\n222 " });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), `/admin/orders/${id}?msg=tracking-emailed`);
  assert.equal(getOrder(t.db, id)!.tracking, "Z 111 222");
  assert.equal(getOrder(t.db, id)!.status, "shipped");
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);
  assert.equal(t.mail.sent[0]!.to, "ada@example.com");
  assert.equal(t.mail.sent[0]!.subject, `Kettlebird: tracking for order ${order.number}`);
  assert.match(t.mail.sent[0]!.text, /on its way\. Here is how to follow it\.\n\nYour tracking number: Z 111 222\n\nYou can see your order here:/);
  assert.ok(t.mail.sent[0]!.text.includes(`http://shop.test/order/${order.token}`));
  assert.match(await customerPage(), /Your tracking number: <strong class="tracking">Z 111 222<\/strong>/);
  const after = await c.page(`/admin/orders/${id}?msg=tracking-emailed`);
  assert.match(after, /Tracking saved\. The customer gets an email with it\./);
  assert.match(after, /<h2>Change the tracking<\/h2>/);
  assert.match(after, /value="Z 111 222"/);
  assert.match(after, /tracking for order KB-\d+ → ada@example.com: <strong>sent<\/strong>/);

  // The same text again (a second click): nothing changes, and no second email.
  res = await save({ email: "1", tracking: "Z 111 222" });
  assert.equal(res.headers.get("location"), `/admin/orders/${id}?msg=tracking-same`);
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 1);

  // A fix: a new email that says it replaces the old one.
  res = await save({ email: "1", tracking: "https://tracking.example.cz/?id=Z111223" });
  assert.equal(res.headers.get("location"), `/admin/orders/${id}?msg=tracking-emailed`);
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 2);
  assert.match(
    t.mail.sent[1]!.text,
    /The tracking for it changed\. Please use this one, not the one from before\.\n\nFollow your parcel here:\nhttps:\/\/tracking\.example\.cz\/\?id=Z111223\n/,
  );
  assert.match(await customerPage(), /<a class="tracking" href="https:\/\/tracking\.example\.cz\/\?id=Z111223"[^>]*>Follow your parcel<\/a>/);

  // Box unticked: saved, no email.
  res = await save({ tracking: "Z 333" });
  assert.equal(res.headers.get("location"), `/admin/orders/${id}?msg=tracking`);
  assert.equal(getOrder(t.db, id)!.tracking, "Z 333");
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 2);
  assert.match(await customerPage(), /Your tracking number: <strong class="tracking">Z 333<\/strong>/);

  // Empty removes it, and sends nothing, even with the box ticked.
  res = await save({ email: "1", tracking: "   " });
  assert.equal(res.headers.get("location"), `/admin/orders/${id}?msg=tracking-removed`);
  assert.equal(getOrder(t.db, id)!.tracking, "");
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 2);
  assert.match(await customerPage(), /Your order is on its way\.<\/p>/);
  assert.doesNotMatch(await c.page(`/admin/orders/${id}`), /<dt>Tracking/);

  // Added again after that: a third email, again "here is how to follow it".
  await save({ email: "1", tracking: "Z 444" });
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 3);
  assert.match(t.mail.sent[2]!.text, /Here is how to follow it\.\n\nYour tracking number: Z 444\n/);
});

test("tracking change: refused before shipping, too long keeps the form, needs the form token", async () => {
  const t = makeTestApp();
  const { c, csrf } = await loggedIn(t);

  // A paid order has the ship form, not the tracking form.
  const waiting = await paidOrder(t);
  assert.doesNotMatch(await c.page(`/admin/orders/${waiting}`), /\/tracking" class="panel"/);
  const early = await c.post(`/admin/orders/${waiting}/tracking`, { _csrf: csrf, tracking: "Z 1" });
  assert.equal(early.status, 409);
  assert.equal(getOrder(t.db, waiting)!.tracking, "");
  assert.equal(getOrder(t.db, waiting)!.status, "paid");
  assert.equal((await c.post("/admin/orders/9999/tracking", { _csrf: csrf, tracking: "Z 1" })).status, 404);

  const id = await paidOrder(t);
  await c.post(`/admin/orders/${id}/ship`, { _csrf: csrf, tracking: "Z 1" });
  await flushOutbox(t.deps);
  t.mail.sent.length = 0;

  const long = "Z".repeat(301);
  const res = await c.post(`/admin/orders/${id}/tracking`, { _csrf: csrf, tracking: long });
  assert.equal(res.status, 422);
  const page = await res.text();
  assert.match(page, /The tracking number or link is too long\. It can have at most 300 characters\./);
  assert.ok(page.includes(`value="${long}"`));
  assert.match(page, /name="email" value="1"> Email the customer the new tracking/, "the email box stays unticked");
  assert.equal(getOrder(t.db, id)!.tracking, "Z 1");

  assert.equal((await c.post(`/admin/orders/${id}/tracking`, { tracking: "Z 2" })).status, 403);
  assert.equal((await t.client().post(`/admin/orders/${id}/tracking`, { tracking: "Z 2" })).status, 403);
  assert.equal(getOrder(t.db, id)!.tracking, "Z 1");
  await flushOutbox(t.deps);
  assert.equal(t.mail.sent.length, 0);
});

test("back office pages are not cached", async () => {
  const t = makeTestApp();
  const { c } = await loggedIn(t);
  assert.equal((await c.get("/admin")).headers.get("cache-control"), "no-store");
});
