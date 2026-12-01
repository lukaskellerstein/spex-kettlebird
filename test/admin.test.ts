import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, ADMIN_PASSWORD, loggedIn, makeTestApp } from "./helpers.ts";
import { createUser, hashPassword, setPassword, verifyPassword } from "../src/auth.ts";
import { getOrder } from "../src/orders.ts";
import { flushOutbox } from "../src/email/outbox.ts";

const PASSWORD = ADMIN_PASSWORD;

test("passwords are hashed with scrypt and checked", () => {
  const h = hashPassword("tea-for-two-please");
  assert.match(h, /^scrypt\$/);
  assert.ok(verifyPassword("tea-for-two-please", h));
  assert.ok(!verifyPassword("tea-for-three", h));
  assert.ok(!verifyPassword("x", "garbage"));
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
  createUser(t.db, { email: "mia@kettlebird.test", name: "Mia", password: PASSWORD }, new Date());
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
  createUser(t.db, { email: "mia@kettlebird.test", name: "Mia", password: PASSWORD }, new Date());
  const c = t.client();
  for (let i = 0; i < 8; i++) await c.post("/admin/login", { email: "mia@kettlebird.test", password: `guess-${i}-guess` });
  const blocked = await c.post("/admin/login", { email: "mia@kettlebird.test", password: PASSWORD });
  assert.equal(blocked.status, 429, "even the right password waits");
  const other = t.client();
  other.ip = "10.0.0.99";
  assert.equal((await other.post("/admin/login", { email: "mia@kettlebird.test", password: PASSWORD })).status, 303);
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

  assert.ok(setPassword(t.db, "mia@kettlebird.test", "reset-by-cli-1"));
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

test("back office pages are not cached", async () => {
  const t = makeTestApp();
  const { c } = await loggedIn(t);
  assert.equal((await c.get("/admin")).headers.get("cache-control"), "no-store");
});
