import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, loggedIn, makeTestApp } from "./helpers.ts";
import { richText } from "../src/lib/html.ts";
import { getLegalText, getVatMode, LEGAL_PAGES, missingLegal, setLegalText, setVatMode } from "../src/legal.ts";
import { flushOutbox } from "../src/email/outbox.ts";

const RETURNS = "## Your right to cancel\n\nYou can cancel within 14 days.\n\n- Unopened tea only\n- We pay the return post";

function legalForm(csrf: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    _csrf: csrf,
    vat: "included",
    text_notice: "Kettlebird Ltd\n1 Leaf Lane\nTeaton",
    text_terms: "Our terms.",
    text_returns: RETURNS,
    text_privacy: "We keep your address for the courier.",
    ...extra,
  };
}

test("rich text: paragraphs, line breaks, headings and lists, all escaped", () => {
  const out = richText("## Who we are\nKettlebird Ltd\n1 Leaf Lane\n\n- one\n- <b>two</b>\n\n<script>alert(1)</script>").value;
  assert.equal(
    out,
    "<h2>Who we are</h2><p>Kettlebird Ltd<br>1 Leaf Lane</p><ul><li>one</li><li>&lt;b&gt;two&lt;/b&gt;</li></ul><p>&lt;script&gt;alert(1)&lt;/script&gt;</p>",
  );
  assert.equal(richText("  \n\n ").value, "");
});

test("every store page links the four legal pages in the footer", async () => {
  const t = makeTestApp();
  const home = await t.client().page("/");
  for (const p of LEGAL_PAGES) assert.match(home, new RegExp(`<a href="${p.path}">${p.title}</a>`));
});

test("a legal page shows its text; an empty one says it is not written yet", async () => {
  const t = makeTestApp();
  const c = t.client();
  assert.match(await c.page("/terms"), /We are still writing this page/);
  setLegalText(t.db, "terms", "## Orders\n\nAn order is <binding> when you pay.");
  const page = await c.page("/terms");
  assert.match(page, /<h1>Terms<\/h1>/);
  assert.match(page, /<h2>Orders<\/h2>/);
  assert.match(page, /An order is &lt;binding&gt; when you pay\./);
  for (const p of LEGAL_PAGES) assert.equal((await c.get(p.path)).status, 200, p.path);
});

test("VAT: nothing is said until the owners choose; then basket, checkout and footer say it", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Teapot", priceCents: 2000, stock: 3 });
  const c = t.client();
  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  assert.doesNotMatch(await c.page("/checkout"), /VAT/);

  setVatMode(t.db, "included");
  for (const path of ["/basket", "/checkout"]) {
    const page = await c.page(path);
    // Once in the totals panel, once in the footer.
    assert.equal(page.match(/All prices include VAT\./g)?.length, 2, path);
  }
  assert.match(await c.page("/"), /All prices include VAT\./);

  setVatMode(t.db, "none");
  const checkout = await c.page("/checkout");
  assert.match(checkout, /not registered for VAT, so we charge no VAT/);
  assert.doesNotMatch(checkout, /include VAT/);
});

test("checkout links the terms, returns and privacy pages before payment", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Teapot", stock: 3 });
  const c = t.client();
  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  const page = await c.page("/checkout");
  const form = page.slice(page.indexOf('<form method="post" action="/checkout"'), page.indexOf("</form>"));
  assert.match(form, /you accept our <a href="\/terms"/);
  assert.match(form, /<a href="\/returns"/);
  assert.match(form, /<a href="\/privacy"/);
});

test("back office: save the legal texts and the VAT choice", async () => {
  const t = makeTestApp();
  const { c, csrf } = await loggedIn(t);
  const before = await c.page("/admin/legal");
  assert.match(before, /Before you go live/);
  assert.match(await c.page("/admin"), /Before you go live:<\/strong> fill in the Legal notice page, the Terms page/);

  const res = await c.post("/admin/legal", legalForm(csrf, { text_terms: "Line one\r\nLine two" }));
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/admin/legal?msg=saved");
  assert.equal(getVatMode(t.db), "included");
  assert.equal(getLegalText(t.db, "terms"), "Line one\nLine two", "Windows line ends are cleaned");
  assert.equal(getLegalText(t.db, "returns"), RETURNS);
  assert.deepEqual(missingLegal(t.db), []);

  const after = await c.page("/admin/legal?msg=saved");
  assert.match(after, /Saved\./);
  assert.doesNotMatch(after, /Before you go live/);
  assert.match(after, /value="included" checked/);
  assert.match(after, /<textarea[^>]*name="text_notice"[^>]*>Kettlebird Ltd\n1 Leaf Lane\nTeaton<\/textarea>/);
  assert.doesNotMatch(await c.page("/admin"), /Before you go live/);
  assert.match(await t.client().page("/legal-notice"), /Kettlebird Ltd<br>1 Leaf Lane<br>Teaton/);
});

test("back office: a bad VAT value or a too long text is refused, and nothing is saved", async () => {
  const t = makeTestApp();
  const { c, csrf } = await loggedIn(t);
  const bad = await c.post("/admin/legal", legalForm(csrf, { vat: "maybe" }));
  assert.equal(bad.status, 422);
  assert.match(await bad.text(), /pick one of the VAT choices/);

  const long = await c.post("/admin/legal", legalForm(csrf, { text_privacy: "x".repeat(40_001) }));
  assert.equal(long.status, 422);
  const text = await long.text();
  assert.match(text, /The Privacy text is too long/);
  assert.match(text, /Kettlebird Ltd/, "the form keeps what was typed");

  assert.equal(getVatMode(t.db), null);
  assert.equal(getLegalText(t.db, "notice"), "");
});

test("back office: the legal form needs a login and the CSRF token", async () => {
  const t = makeTestApp();
  const anon = t.client();
  assert.equal((await anon.get("/admin/legal")).status, 303);
  assert.equal((await anon.post("/admin/legal", { vat: "none" })).status, 403);
  const { c } = await loggedIn(t);
  assert.equal((await c.post("/admin/legal", legalForm("wrong"))).status, 403);
  assert.equal(getVatMode(t.db), null);
});

test("the confirmation email carries the VAT sentence and the returns text", async () => {
  const t = makeTestApp();
  setVatMode(t.db, "included");
  setLegalText(t.db, "returns", RETURNS);
  const pot = addProduct(t.db, { name: "Teapot", priceCents: 2000, stock: 3 });
  const c = t.client();
  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  const res = await c.post("/checkout", {
    name: "Ada Brew",
    email: "ada@example.com",
    addressLine1: "1 Leaf Lane",
    postalCode: "12345",
    city: "Teaton",
  });
  await c.post(`${new URL(res.headers.get("location")!).pathname}/pay`);
  await flushOutbox(t.deps);
  const mail = t.mail.sent.find((m) => m.to === "ada@example.com")!;
  assert.match(mail.text, /Total {5}€24\.90\n\n {2}All prices include VAT\./);
  assert.match(mail.text, /Returns\n-------\n\n## Your right to cancel\n\nYou can cancel within 14 days\./);
  assert.match(mail.text, /Terms of sale: http:\/\/shop\.test\/terms/);
  assert.match(mail.text, /Privacy: http:\/\/shop\.test\/privacy/);
});

test("the confirmation email says nothing about VAT or returns before the owners write them", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Teapot", stock: 3 });
  const c = t.client();
  await c.post("/basket/add", { variant: pot.variantIds[0]!, quantity: 1 });
  const res = await c.post("/checkout", { name: "Bo", email: "bo@example.com", addressLine1: "2 Road", postalCode: "1", city: "X" });
  await c.post(`${new URL(res.headers.get("location")!).pathname}/pay`);
  await flushOutbox(t.deps);
  const mail = t.mail.sent.find((m) => m.to === "bo@example.com")!;
  assert.doesNotMatch(mail.text, /VAT/);
  assert.doesNotMatch(mail.text, /Returns\n/);
});
