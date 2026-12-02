import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { createUser } from "../src/auth.ts";

const PASSWORD = "correct horse battery";

async function withServer(fn: (base: string, db: ReturnType<typeof openDb>) => Promise<void>) {
  const db = openDb(":memory:");
  createUser(db, "Owner@Example.com", PASSWORD);
  const server = createApp({ db, sessionSecret: "test-secret" });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`, db);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const post = (url: string, body: Record<string, string>, cookie?: string) =>
  fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) },
    body: new URLSearchParams(body),
  });

async function signIn(base: string): Promise<string> {
  const res = await post(`${base}/admin/login`, { email: "owner@example.com", password: PASSWORD });
  assert.equal(res.status, 303);
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

test("back-office URLs send a person who is not signed in to the sign-in page", async () => {
  await withServer(async (base) => {
    for (const path of ["/admin", "/admin/", "/admin/products", "/admin/products/new", "/admin/anything/else"]) {
      const res = await fetch(`${base}${path}`, { redirect: "manual" });
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get("location"), "/admin/login", path);
    }
    const res = await post(`${base}/admin/products`, {});
    assert.equal(res.headers.get("location"), "/admin/login");
    assert.equal((await fetch(`${base}/admin/login`)).status, 200);
  });
});

test("a correct email and password sign in with a HttpOnly cookie, and the back office opens", async () => {
  await withServer(async (base) => {
    const res = await post(`${base}/admin/login`, { email: "owner@example.com", password: PASSWORD });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/admin");
    assert.match(res.headers.get("set-cookie")!, /HttpOnly/);
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const home = await fetch(`${base}/admin`, { headers: { cookie } });
    assert.equal(home.status, 200);
  });
});

test("a wrong password and an unknown email get the same refusal", async () => {
  await withServer(async (base) => {
    const wrongPassword = await post(`${base}/admin/login`, { email: "owner@example.com", password: "nope" });
    const wrongEmail = await post(`${base}/admin/login`, { email: "who@example.com", password: PASSWORD });
    assert.equal(wrongPassword.status, 401);
    assert.equal(wrongEmail.status, 401);
    assert.equal(await wrongPassword.text(), await wrongEmail.text());
    assert.equal(wrongPassword.headers.get("set-cookie"), null);
  });
});

test("a forged or altered cookie does not open the back office", async () => {
  await withServer(async (base) => {
    const cookie = await signIn(base);
    const forged = cookie.slice(0, -1) + (cookie.endsWith("0") ? "1" : "0");
    const res = await fetch(`${base}/admin`, { headers: { cookie: forged }, redirect: "manual" });
    assert.equal(res.status, 303);
  });
});

test("sign-out ends the session, even for a copy of the old cookie", async () => {
  await withServer(async (base) => {
    const cookie = await signIn(base);
    const out = await post(`${base}/admin/logout`, {}, cookie);
    assert.equal(out.status, 303);
    assert.match(out.headers.get("set-cookie")!, /Max-Age=0/);
    const res = await fetch(`${base}/admin`, { headers: { cookie }, redirect: "manual" });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/admin/login");
  });
});

test("the stored password is a slow hash, not the password", async () => {
  await withServer(async (_base, db) => {
    const row = db.prepare("SELECT password_hash FROM users").get() as { password_hash: string };
    assert.notEqual(row.password_hash, PASSWORD);
    assert.ok(!row.password_hash.includes(PASSWORD));
    assert.match(row.password_hash, /^scrypt\$\d+\$\d+\$\d+\$[0-9a-f]+\$[0-9a-f]+$/);
  });
});
