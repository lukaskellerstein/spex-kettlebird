import { test } from "node:test";
import assert from "node:assert/strict";

import { SEED } from "./catalog.ts";
import type { Product } from "./catalog.ts";
import {
  addPiece,
  basketLines,
  basketPieces,
  basketSetCookie,
  basketTotal,
  knownEntries,
  readBasket,
  removeLine,
  setAmount,
} from "./basket.ts";

// id = index + 1: Sencha is 1, Da Hong Pao 6, Cast-iron teapot 9.
const PRODUCTS: Product[] = SEED.map((product, i) => ({ ...product, id: i + 1 }));
const SENCHA = PRODUCTS[0];
const DA_HONG_PAO = PRODUCTS[5];
const TEAPOT = PRODUCTS[8];

test("the seed ids used here", () => {
  assert.equal(SENCHA.name, "Sencha");
  assert.equal(DA_HONG_PAO.name, "Da Hong Pao");
  assert.equal(DA_HONG_PAO.stock, 0);
  assert.equal(TEAPOT.name, "Cast-iron teapot");
});

test("readBasket reads 1:2.9:1 as 2 entries", () => {
  assert.deepEqual(readBasket("basket=1:2.9:1"), [
    { id: 1, amount: 2 },
    { id: 9, amount: 1 },
  ]);
  assert.deepEqual(readBasket("other=x; basket=1:2.9:1; more=y"), [
    { id: 1, amount: 2 },
    { id: 9, amount: 1 },
  ]);
});

test("readBasket gives [] for a value it cannot read and for no cookie", () => {
  assert.deepEqual(readBasket("basket=hello"), []);
  assert.deepEqual(readBasket("basket=1:0"), []);
  assert.deepEqual(readBasket("basket=1:2.1:3"), []);
  assert.deepEqual(readBasket(undefined), []);
  assert.deepEqual(readBasket(""), []);
  assert.deepEqual(readBasket("other=1:2"), []);
});

test("basketSetCookie writes the D12 line", () => {
  assert.equal(
    basketSetCookie([{ id: 1, amount: 2 }, { id: 9, amount: 1 }]),
    "basket=1:2.9:1; Max-Age=7200; Path=/; HttpOnly; SameSite=Lax",
  );
  assert.equal(basketSetCookie([]), "basket=; Max-Age=0; Path=/");
});

test("knownEntries keeps the entries whose id is a product, in order", () => {
  const entries = [{ id: 9, amount: 1 }, { id: 99, amount: 3 }, { id: 1, amount: 2 }];
  assert.deepEqual(knownEntries(entries, PRODUCTS), [{ id: 9, amount: 1 }, { id: 1, amount: 2 }]);
});

test("addPiece adds 1 up to the stock and leaves a stock of 0 alone", () => {
  const given = [{ id: 1, amount: 10 }];
  assert.deepEqual(addPiece(given, SENCHA), [{ id: 1, amount: 10 }]);
  assert.deepEqual(addPiece([], SENCHA), [{ id: 1, amount: 1 }]);
  assert.deepEqual(addPiece([{ id: 1, amount: 2 }], SENCHA), [{ id: 1, amount: 3 }]);
  assert.deepEqual(addPiece(given, DA_HONG_PAO), [{ id: 1, amount: 10 }]);
  assert.deepEqual(given, [{ id: 1, amount: 10 }]);
});

test("setAmount holds to the stock and 0 takes the line out", () => {
  const given = [{ id: 1, amount: 2 }, { id: 9, amount: 1 }];
  assert.deepEqual(setAmount(given, SENCHA, 11), [{ id: 1, amount: 10 }, { id: 9, amount: 1 }]);
  assert.deepEqual(setAmount(given, SENCHA, 0), [{ id: 9, amount: 1 }]);
  assert.deepEqual(setAmount([], TEAPOT, 3), [{ id: 9, amount: 3 }]);
  assert.deepEqual(setAmount(given, DA_HONG_PAO, 2), given);
  assert.deepEqual(given, [{ id: 1, amount: 2 }, { id: 9, amount: 1 }]);
});

test("removeLine takes the line out or changes nothing", () => {
  const given = [{ id: 1, amount: 2 }, { id: 9, amount: 1 }];
  assert.deepEqual(removeLine(given, 1), [{ id: 9, amount: 1 }]);
  assert.deepEqual(removeLine(given, 6), given);
  assert.equal(given.length, 2);
});

test("basketLines holds the amount to the stock", () => {
  const lines = basketLines(readBasket("basket=1:15"), PRODUCTS);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].product.name, "Sencha");
  assert.equal(lines[0].amount, 10);
  assert.equal(lines[0].sumCzk, 1890);
  assert.equal(lines[0].stockNote, "Only 10 in stock");
});

test("basketLines shows a stock of 0 as Out of stock", () => {
  const lines = basketLines([{ id: 6, amount: 2 }], PRODUCTS);
  assert.equal(lines[0].amount, 0);
  assert.equal(lines[0].sumCzk, 0);
  assert.equal(lines[0].stockNote, "Out of stock");
});

test("basketLines leaves out unknown ids and keeps the cookie order", () => {
  const lines = basketLines([{ id: 9, amount: 1 }, { id: 99, amount: 1 }, { id: 1, amount: 2 }], PRODUCTS);
  assert.deepEqual(lines.map((l) => l.product.id), [9, 1]);
  assert.equal(lines[1].stockNote, "");
});

test("basketTotal and basketPieces of 2 Sencha and 1 teapot", () => {
  const lines = basketLines(readBasket("basket=1:2.9:1"), PRODUCTS);
  assert.equal(basketTotal(lines), 1668);
  assert.equal(basketPieces(lines), 3);
});

test("the Set-Cookie line of every product in stock at 10 is under 4096 bytes", () => {
  const entries = PRODUCTS.filter((p) => p.stock > 0).map((p) => ({ id: p.id, amount: 10 }));
  assert.equal(entries.length, 9);
  assert.ok(Buffer.byteLength(basketSetCookie(entries)) < 4096);
});
