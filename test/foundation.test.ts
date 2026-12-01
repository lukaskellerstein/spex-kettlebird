import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { html, raw, paragraphs } from "../src/lib/html.ts";
import { formatMoney, parseMoney, centsToInput } from "../src/lib/money.ts";
import { Router } from "../src/lib/router.ts";
import { loadConfig, ConfigError } from "../src/config.ts";
import { openDb, schemaVersion, migrate, transaction, backupTo } from "../src/db.ts";
import { makeTestApp } from "./helpers.ts";
import { seedDemoProducts } from "../src/seed.ts";
import { listAllProducts, variantProblem } from "../src/catalog.ts";

test("html escapes values but keeps nested templates", () => {
  const name = `<script>alert("x")</script>`;
  const out = html`<p>${name}</p>${html`<b>${"&"}</b>`}${raw("<i>ok</i>")}${[1, 2].map((n) => html`<em>${n}</em>`)}`;
  assert.equal(
    out.value,
    `<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p><b>&amp;</b><i>ok</i><em>1</em><em>2</em>`,
  );
  assert.equal(html`${null}${undefined}${false}`.value, "");
  assert.equal(paragraphs("one\n\n<two>").value, "<p>one</p><p>&lt;two&gt;</p>");
});

test("money parses and formats in cents", () => {
  assert.equal(parseMoney("12.50"), 1250);
  assert.equal(parseMoney("12,5"), 1250);
  assert.equal(parseMoney(" 7 "), 700);
  assert.equal(parseMoney("1.999"), null);
  assert.equal(parseMoney("-3"), null);
  assert.equal(parseMoney("abc"), null);
  assert.equal(centsToInput(490), "4.90");
  assert.equal(formatMoney(1250, { currency: "EUR", locale: "en-IE" }), "€12.50");
});

test("router matches params and tells 404 from 405", () => {
  const r = new Router<null>();
  r.get("/products/:slug", () => new Response("x"));
  const m = r.match("GET", "/products/sencha");
  assert.ok(m && m !== "method-not-allowed");
  assert.deepEqual(m.params, { slug: "sencha" });
  assert.equal(r.match("POST", "/products/sencha"), "method-not-allowed");
  assert.equal(r.match("GET", "/nope"), null);
});

test("config refuses unsafe production settings", () => {
  assert.throws(() => loadConfig({ NODE_ENV: "production", PAYMENT_PROVIDER: "fake" }), ConfigError);
  assert.throws(
    () =>
      loadConfig({
        NODE_ENV: "production",
        BASE_URL: "http://shop.example",
        STRIPE_SECRET_KEY: "sk",
        STRIPE_WEBHOOK_SECRET: "wh",
        SMTP_URL: "smtp://x",
      }),
    /https/,
  );
  const ok = loadConfig({
    NODE_ENV: "production",
    BASE_URL: "https://shop.example/",
    STRIPE_SECRET_KEY: "sk",
    STRIPE_WEBHOOK_SECRET: "wh",
    SMTP_URL: "smtp://x",
  });
  assert.equal(ok.baseUrl, "https://shop.example");
  assert.equal(ok.payment.provider, "stripe");
  const dev = loadConfig({});
  assert.equal(dev.payment.provider, "fake");
  assert.equal(dev.mail.transport, "log");
  assert.deepEqual([dev.currency, dev.locale, dev.country], ["CZK", "cs-CZ", "Czechia"], "the shop is Czech by default");
});

test("database migrates once and re-running is a no-op", () => {
  const db = openDb(":memory:");
  const v = schemaVersion(db);
  assert.ok(v >= 1);
  migrate(db);
  assert.equal(schemaVersion(db), v);
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
    (t) => t.name,
  );
  for (const t of ["products", "variants", "images", "orders", "order_lines", "emails", "users", "sessions", "settings"]) {
    assert.ok(tables.includes(t), `missing table ${t}`);
  }
});

test("transaction rolls back on error and nests", () => {
  const db = openDb(":memory:");
  assert.throws(() =>
    transaction(db, () => {
      db.prepare("INSERT INTO settings (key, value) VALUES ('a', '1')").run();
      transaction(db, () => db.prepare("INSERT INTO settings (key, value) VALUES ('b', '2')").run());
      throw new Error("boom");
    }),
  );
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM settings").get() as { n: number }).n, 0);
});

test("backup writes a full copy of a file database", () => {
  const dir = mkdtempSync(join(tmpdir(), "kb-"));
  try {
    const db = openDb(join(dir, "shop.db"));
    db.prepare("INSERT INTO settings (key, value) VALUES ('hello', 'world')").run();
    backupTo(db, join(dir, "backups", "copy.db"));
    db.close();
    const copy = openDb(join(dir, "backups", "copy.db"));
    assert.deepEqual({ ...(copy.prepare("SELECT value FROM settings WHERE key='hello'").get() as object) }, { value: "world" });
    copy.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("demo data fills an empty store once, and follows the sizes rule", () => {
  const db = openDb(":memory:");
  const n = seedDemoProducts(db, new Date());
  assert.ok(n > 0);
  assert.equal(seedDemoProducts(db, new Date()), 0, "a second run adds nothing");
  for (const p of listAllProducts(db)) assert.equal(variantProblem(p.kind, p.variants), null, p.name);
});

test("app serves pages, static files, security headers, and 404", async () => {
  const t = makeTestApp();
  const c = t.client();
  const home = await c.get("/");
  assert.equal(home.status, 200);
  assert.match(home.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  assert.equal(home.headers.get("x-content-type-options"), "nosniff");
  assert.match(await home.text(), /Test mode/);
  const css = await c.get("/static/style.css");
  assert.equal(css.status, 200);
  assert.match(css.headers.get("content-type") ?? "", /text\/css/);
  assert.equal((await c.get("/static/../package.json")).status, 404);
  assert.equal((await c.get("/no-such-page")).status, 404);
});

test("app refuses a form post from another site", async () => {
  const t = makeTestApp();
  const res = await t.client().post("/basket/add", { variant: 1, quantity: 1 }, { origin: "https://evil.example" });
  assert.equal(res.status, 403);
});
