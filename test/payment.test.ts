import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FAKE_FAIL_TOKEN, createFakePayments, defaultPayments } from "../src/payment.ts";
import type { PaymentProvider } from "../src/payment.ts";

const req = { amountHellers: 29900, currency: "CZK", reference: "s1" };

test("the fake succeeds by default and gives a payment id", async () => {
  const p: PaymentProvider = createFakePayments();
  const r = await p.charge(req);
  assert.equal(r.ok, true);
  if (r.ok) assert.match(r.paymentId, /^fake-\d+$/);
});

test("the fake fails by its setting", async () => {
  const p = createFakePayments({ outcome: "fail" });
  const r = await p.charge(req);
  assert.equal(r.ok, false);
  p.outcome = "succeed";
  assert.equal((await p.charge(req)).ok, true);
});

test("the fake fails on the magic token and succeeds on any other", async () => {
  const p = createFakePayments();
  assert.equal((await p.charge({ ...req, token: FAKE_FAIL_TOKEN })).ok, false);
  assert.equal((await p.charge({ ...req, token: "ok" })).ok, true);
  assert.equal(p.calls.length, 2);
});

test("the default provider is the fake, set by KB_FAKE_PAYMENT", async () => {
  assert.equal((await defaultPayments({}).charge(req)).ok, true);
  assert.equal((await defaultPayments({ KB_FAKE_PAYMENT: "fail" }).charge(req)).ok, false);
});

test("shop code asks the interface only: the fake is imported nowhere but the payment module and app wiring", () => {
  for (const file of ["../src/app.ts", "../src/basket.ts", "../src/checkout.ts"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.ok(!src.includes("createFakePayments"), `${file} must not use the fake directly`);
  }
});

test("the payment module uses no network and no key", () => {
  const src = readFileSync(new URL("../src/payment.ts", import.meta.url), "utf8");
  assert.ok(!/fetch\(|node:http|node:https|node:net|API_KEY|SECRET/.test(src));
});
