import { test } from "node:test";
import assert from "node:assert/strict";

import { GROUPS, SEED } from "./catalog.ts";
import type { Product } from "./catalog.ts";
import { formatPrice, renderStorePage } from "./page.ts";

const PRODUCTS: Product[] = SEED.map((product, i) => ({ ...product, id: i + 1 }));

// The sections of the page, in page order: the group and the HTML inside it.
function sections(html: string): { group: string; body: string }[] {
  return [...html.matchAll(/<section data-group="([^"]*)">([\s\S]*?)<\/section>/g)].map((m) => ({
    group: m[1],
    body: m[2],
  }));
}

// The articles of a piece of HTML, in page order: the product name and the HTML inside it.
function articles(html: string): { name: string; body: string }[] {
  return [...html.matchAll(/<article data-product="([^"]*)">([\s\S]*?)<\/article>/g)].map((m) => ({
    name: m[1],
    body: m[2],
  }));
}

function article(html: string, name: string): string {
  const found = articles(html).find((a) => a.name === name);
  assert.ok(found, `no article for ${name}`);
  return found.body;
}

test("formatPrice is the whole number, one space and CZK, with no thousands mark", () => {
  assert.equal(formatPrice(109), "109 CZK");
  assert.equal(formatPrice(1290), "1290 CZK");
  assert.equal(formatPrice(0), "0 CZK");
});

test("the page is a whole HTML document with one h1 Kettlebird", () => {
  const html = renderStorePage(PRODUCTS);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /<title>Kettlebird<\/title>/);
  assert.equal(html.match(/<h1>/g)?.length, 1);
  assert.match(html, /<h1>Kettlebird<\/h1>/);
  assert.doesNotMatch(html, /<script/);
});

test("the 10 seed products give 5 sections in GROUPS order with 2 articles each, A to Z", () => {
  const html = renderStorePage(PRODUCTS);
  const got = sections(html);
  assert.deepEqual(
    got.map((s) => s.group),
    ["Green", "Black", "Oolong", "Herbal", "Teapots and cups"],
  );
  for (const s of got) {
    assert.match(s.body, new RegExp(`<h2>${s.group}</h2>`));
    assert.equal(articles(s.body).length, 2, `section ${s.group}`);
  }
  assert.deepEqual(
    got.map((s) => articles(s.body).map((a) => a.name)),
    [
      ["Gunpowder", "Sencha"],
      ["Assam", "Darjeeling"],
      ["Da Hong Pao", "Tieguanyin"],
      ["Chamomile", "Peppermint"],
      ["Cast-iron teapot", "Porcelain cup"],
    ],
  );
});

test("an empty group still gets its section", () => {
  const html = renderStorePage(PRODUCTS.filter((p) => p.group !== "Herbal"));
  const got = sections(html);
  assert.deepEqual(
    got.map((s) => s.group),
    [...GROUPS],
  );
  const herbal = got.find((s) => s.group === "Herbal");
  assert.ok(herbal);
  assert.match(herbal.body, /<h2>Herbal<\/h2>/);
  assert.equal(articles(herbal.body).length, 0);
});

test("each article holds its photo, name, text, price and stock mark once", () => {
  const html = renderStorePage(PRODUCTS);
  const sencha = article(html, "Sencha");
  assert.equal(sencha.match(/<img /g)?.length, 1);
  assert.match(sencha, /<img src="\/photos\/sencha\.svg" alt="Sencha">/);
  assert.equal(sencha.match(/<h3>/g)?.length, 1);
  assert.match(sencha, /<h3>Sencha<\/h3>/);
  assert.equal(sencha.match(/<p data-text>/g)?.length, 1);
  assert.match(sencha, /<p data-text>Steamed green tea from Japan, fresh and grassy, with a sweet finish\. A 100 g pack\.<\/p>/);
  assert.equal(sencha.match(/<p data-price>/g)?.length, 1);
  assert.match(sencha, /<p data-price>189 CZK<\/p>/);
  assert.equal(sencha.match(/<p data-stock>/g)?.length, 1);
  assert.match(sencha, /<p data-stock>In stock<\/p>/);
});

test("Da Hong Pao is the one product out of stock", () => {
  const html = renderStorePage(PRODUCTS);
  const stocks = articles(html).map((a) => [a.name, a.body.match(/<p data-stock>([^<]*)<\/p>/)?.[1]]);
  const out = stocks.filter(([, stock]) => stock === "Out of stock").map(([name]) => name);
  assert.deepEqual(out, ["Da Hong Pao"]);
  for (const [name, stock] of stocks) {
    if (name !== "Da Hong Pao") assert.equal(stock, "In stock", `${name}`);
  }
});

test("no stock count shows on the page", () => {
  const products = PRODUCTS.map((p) => (p.stock > 0 ? { ...p, stock: 4321 } : p));
  const html = renderStorePage(products);
  assert.doesNotMatch(html, /4321/);
  for (const a of articles(html)) {
    assert.match(a.body, /<p data-stock>(In stock|Out of stock)<\/p>/);
  }
});

test("a product field with < and & comes out escaped", () => {
  const tricky: Product = {
    id: 99,
    name: `Tea <b>& "Co" 'n'`,
    group: "Green",
    text: "Hot & <strong>",
    priceCzk: 99,
    stock: 1,
    photo: "tea.svg",
  };
  const html = renderStorePage([tricky]);
  const name = "Tea &lt;b&gt;&amp; &quot;Co&quot; &#39;n&#39;";
  assert.match(html, new RegExp(`<article data-product="${name}">`));
  assert.match(html, new RegExp(`alt="${name}"`));
  assert.match(html, new RegExp(`<h3>${name}</h3>`));
  assert.match(html, /<p data-text>Hot &amp; &lt;strong&gt;<\/p>/);
  assert.doesNotMatch(html, /<b>/);
  assert.doesNotMatch(html, /<strong>/);
  assert.doesNotMatch(html, /& /);
});

test("each product in stock has one Add to basket form with its id, Da Hong Pao none", () => {
  const html = renderStorePage(PRODUCTS, 3);
  assert.equal(html.match(/<form method="post" action="\/basket\/add">/g)?.length, 9);
  for (const product of PRODUCTS) {
    const body = article(html, product.name);
    if (product.stock >= 1) {
      assert.equal(body.match(/action="\/basket\/add"/g)?.length, 1, product.name);
      assert.match(body, new RegExp(`<input type="hidden" name="id" value="${product.id}">`));
      assert.match(body, /<button>Add to basket<\/button>/);
      assert.ok(body.indexOf("<form") > body.indexOf("<p data-stock>"), product.name);
    } else {
      assert.doesNotMatch(body, /\/basket\/add/, product.name);
    }
  }
  assert.doesNotMatch(article(html, "Da Hong Pao"), /<form/);
});

test("the Basket link follows the h1 and reads the pieces, 0 with no second argument", () => {
  assert.match(
    renderStorePage(PRODUCTS),
    /<h1>Kettlebird<\/h1>\n<a href="\/basket" data-basket-link>Basket \(0\)<\/a>/,
  );
  const html = renderStorePage(PRODUCTS, 3);
  assert.equal(html.match(/data-basket-link/g)?.length, 1);
  assert.match(html, /<a href="\/basket" data-basket-link>Basket \(3\)<\/a>/);
});
