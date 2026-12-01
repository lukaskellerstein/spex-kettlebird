import { test } from "node:test";
import assert from "node:assert/strict";

import { SEED } from "./catalog.ts";
import type { Product } from "./catalog.ts";
import type { BasketLine } from "./basket.ts";
import { renderBasketPage } from "./basket-page.ts";

// id = index + 1.
const PRODUCTS: Product[] = SEED.map((product, i) => ({ ...product, id: i + 1 }));
const SENCHA = PRODUCTS.find((p) => p.name === "Sencha")!;
const TEAPOT = PRODUCTS.find((p) => p.name === "Cast-iron teapot")!;

function line(product: Product, amount: number, stockNote = ""): BasketLine {
  return { product, amount, sumCzk: product.priceCzk * amount, stockNote };
}

test("2 Sencha and 1 Cast-iron teapot render 2 articles in order, the sums and the total", () => {
  const html = renderBasketPage([line(SENCHA, 2), line(TEAPOT, 1)]);
  assert.equal(html.split("<article data-line=").length - 1, 2);
  const sencha = html.indexOf(`<article data-line="Sencha">`);
  const teapot = html.indexOf(`<article data-line="Cast-iron teapot">`);
  assert.ok(sencha !== -1 && teapot !== -1 && sencha < teapot);
  assert.ok(html.includes("<p data-sum>378 CZK</p>"));
  assert.ok(html.includes("<p data-sum>1290 CZK</p>"));
  assert.ok(html.includes("<p data-total>1668 CZK</p>"));
  assert.ok(html.includes(`<a href="/">Back to the store</a>`));
  assert.ok(html.includes(`<input type="number" name="amount" value="2" min="0" max="${SENCHA.stock}">`));
  assert.ok(!html.includes("Your basket is empty"));
  assert.ok(html.includes("<title>Basket - Kettlebird</title>"));
  assert.ok(html.includes("<h1>Basket</h1>"));
  assert.ok(!html.includes("<script"));
});

test("a stock note shows when given, and is left out when empty", () => {
  const html = renderBasketPage([line(SENCHA, 10, "Only 10 in stock"), line(TEAPOT, 1, "")]);
  assert.ok(html.includes("<p data-stock-note>Only 10 in stock</p>"));
  assert.equal(html.split("data-stock-note").length - 1, 1);
  const teapotPart = html.slice(html.indexOf(`<article data-line="Cast-iron teapot">`));
  assert.ok(!teapotPart.includes("data-stock-note"));
});

test("no line renders the empty note and the link, and no total", () => {
  const html = renderBasketPage([]);
  assert.ok(html.includes("<p data-empty>Your basket is empty</p>"));
  assert.ok(html.includes(`<a href="/">`));
  assert.ok(!html.includes("data-total"));
  assert.ok(!html.includes("<article"));
});

test("product fields are escaped", () => {
  const evil: Product = { ...SENCHA, name: `<b>"x"&'y'</b>` };
  const html = renderBasketPage([line(evil, 1)]);
  assert.ok(!html.includes("<b>"));
  assert.ok(html.includes(`data-line="&lt;b&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/b&gt;"`));
});
