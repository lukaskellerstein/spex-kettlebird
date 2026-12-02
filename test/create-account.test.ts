import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { createApp } from "../src/app.ts";
import { checkCredentials } from "../src/auth.ts";
import { addAccount } from "../src/create-account.ts";
import { openDb } from "../src/db.ts";

test("the command creates an account that can sign in, and refuses a duplicate email", () => {
  const db = openDb(":memory:");
  assert.equal(addAccount(db, "Anna@Example.com", "a long enough password"), "created");
  assert.ok(checkCredentials(db, "anna@example.com", "a long enough password") !== undefined);
  assert.equal(addAccount(db, "anna@example.com", "another long password"), "exists");
  assert.equal(checkCredentials(db, "anna@example.com", "another long password"), undefined);
  assert.equal((db.prepare("SELECT count(*) AS n FROM users").get() as { n: number }).n, 1);
});

test("the command refuses a bad email and a short password", () => {
  const db = openDb(":memory:");
  assert.equal(addAccount(db, "not-an-email", "a long enough password"), "bad-email");
  assert.equal(addAccount(db, "a@example.com", "short"), "short-password");
  assert.equal((db.prepare("SELECT count(*) AS n FROM users").get() as { n: number }).n, 0);
});

test("there is no sign-up route: no other way to make an account over HTTP", async () => {
  const db = openDb(":memory:");
  const server = createApp({ db, sessionSecret: "s" });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  try {
    for (const path of ["/signup", "/sign-up", "/register", "/admin/signup", "/admin/register", "/admin/users", "/admin/users/new"]) {
      for (const method of ["GET", "POST"]) {
        const res = await fetch(`http://127.0.0.1:${port}${path}`, {
          method,
          redirect: "manual",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: method === "POST" ? "email=x@example.com&password=a+long+enough+password" : undefined,
        });
        assert.ok(res.status === 404 || res.headers.get("location") === "/admin/login", `${method} ${path}: ${res.status}`);
      }
    }
    assert.equal((db.prepare("SELECT count(*) AS n FROM users").get() as { n: number }).n, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("the README tells how to create an account", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /npm run create-account/);
});
