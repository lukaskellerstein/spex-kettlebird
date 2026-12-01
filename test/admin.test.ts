import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, hiddenField, makeTestApp, type Client } from "./helpers.ts";
import { createUser, hashPassword, setPassword, verifyPassword } from "../src/auth.ts";
import { getOrder } from "../src/orders.ts";

const PASSWORD = "correct horse battery";

export async function loggedIn(t: ReturnType<typeof makeTestApp>): Promise<{ c: Client; csrf: string }> {
  createUser(t.db, { email: "Mia@Kettlebird.test", name: "Mia", password: PASSWORD }, new Date());
  const c = t.client();
  const res = await c.post("/admin/login", { email: "mia@kettlebird.test", password: PASSWORD });
  assert.equal(res.status, 303);
  const page = await c.page("/admin");
  return { c, csrf: hiddenField(page, "_csrf") };
}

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

test("back office pages are not cached", async () => {
  const t = makeTestApp();
  const { c } = await loggedIn(t);
  assert.equal((await c.get("/admin")).headers.get("cache-control"), "no-store");
});
