import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "../src/config.ts";
import { createFileMail, defaultMail } from "../src/mail.ts";
import type { MailProvider } from "../src/mail.ts";

test("the fake writes one file for each email, and a test can read it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kb-mail-"));
  try {
    const mail: MailProvider = createFileMail(join(dir, "out"));
    await mail.send({ to: "a@example.com", subject: "Hello", body: "First" });
    await mail.send({ to: "b@example.com", subject: "Again", body: "Second" });
    const files = readdirSync(join(dir, "out")).sort();
    assert.equal(files.length, 2);
    const first = readFileSync(join(dir, "out", files[0]!), "utf8");
    assert.match(first, /^To: a@example\.com\nSubject: Hello\n\nFirst/);
    assert.match(readFileSync(join(dir, "out", files[1]!), "utf8"), /To: b@example\.com/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the folder comes from the config", () => {
  assert.equal(typeof config.mailFolder, "string");
  assert.ok(config.mailFolder.length > 0);
  assert.equal(typeof defaultMail(config.mailFolder).send, "function");
});

test("shop code asks the interface only: the fake is used nowhere but the mail module and app wiring", () => {
  for (const file of ["../src/app.ts", "../src/orders.ts", "../src/basket.ts", "../src/checkout.ts"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.ok(!src.includes("createFileMail"), `${file} must not use the fake directly`);
  }
});

test("the mail module uses no network and no key", () => {
  const src = readFileSync(new URL("../src/mail.ts", import.meta.url), "utf8");
  assert.ok(!/fetch\(|node:http|node:https|node:net|node:tls|API_KEY|SECRET/.test(src));
});
