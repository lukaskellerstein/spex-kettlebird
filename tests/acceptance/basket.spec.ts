// The basket of 002-basket (contract basket-page.md), read over HTTP: the HTML the store
// sends is what a visitor sees, and the basket lives in the one cookie "basket", so no
// browser is needed (.claude/rules/browser-tests.md).

import { request as playwrightRequest, type APIResponse } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { findAll, parseHtml, textOf, type HtmlElement } from "./support/html";
import { npmStart, type NpmStart } from "./support/npm-start";
import { expect, freePort, test, type RunningStore } from "./support/store";

/** The id of each product, by name, from the data file the store was started with. */
function readIds(store: { dataFile: string }): Record<string, number> {
  const database = new DatabaseSync(store.dataFile, { readOnly: true });
  try {
    const rows = database.prepare("SELECT id, name FROM products").all() as { id: number; name: string }[];
    const ids = Object.fromEntries(rows.map((row) => [row.name, Number(row.id)]));
    for (const name of ["Sencha", "Assam", "Da Hong Pao", "Cast-iron teapot", "Porcelain cup"]) {
      expect(ids[name], `the id of "${name}" in the data file`).toEqual(expect.any(Number));
    }
    return ids;
  } finally {
    database.close();
  }
}

/** One request from a new context with no cookie of its own; `cookie` is the basket value. */
async function send(
  store: RunningStore,
  method: "GET" | "POST",
  address: string,
  options: { cookie?: string; form?: Record<string, string> } = {},
): Promise<{ status: number; location: string | undefined; setCookies: string[]; body: string }> {
  const context = await playwrightRequest.newContext();
  try {
    const headers: Record<string, string> = {};
    if (options.cookie !== undefined) headers.cookie = `basket=${options.cookie}`;
    const response = await context.fetch(`${store.url}${address}`, {
      method,
      headers,
      form: options.form,
      maxRedirects: 0,
    });
    return {
      status: response.status(),
      location: response.headers()["location"],
      setCookies: setCookiesOf(response),
      body: await response.text(),
    };
  } finally {
    await context.dispose();
  }
}

function setCookiesOf(response: APIResponse): string[] {
  return response
    .headersArray()
    .filter((header) => header.name.toLowerCase() === "set-cookie")
    .map((header) => header.value);
}

/** The value of the basket cookie a Set-Cookie list sets: the part before the first ";". */
function basketValue(setCookies: string[]): string | undefined {
  const line = setCookies.find((value) => value.startsWith("basket="));
  return line === undefined ? undefined : line.split(";")[0].slice("basket=".length);
}

const linesOf = (page: HtmlElement) => findAll(page, "article", "data-line");
const lineName = (line: HtmlElement) => line.attrs["data-line"];

function lineNamed(page: HtmlElement, name: string): HtmlElement {
  const lines = linesOf(page);
  expect(lines.map(lineName), `an article data-line="${name}"`).toContain(name);
  return lines.find((line) => lineName(line) === name)!;
}

/** The trimmed text of the first <p> with this attribute. */
function partText(element: HtmlElement, attr: string): string | undefined {
  const part = findAll(element, "p", attr)[0];
  return part ? textOf(part).trim() : undefined;
}

function headingText(line: HtmlElement): string | undefined {
  const h3 = findAll(line, "h3")[0];
  return h3 ? textOf(h3).trim() : undefined;
}

const amountInputs = (line: HtmlElement) => findAll(line, "input").filter((input) => input.attrs.name === "amount");

function amountOf(line: HtmlElement): string | undefined {
  return amountInputs(line)[0]?.attrs.value;
}

async function readBasketPage(store: RunningStore, cookie: string): Promise<HtmlElement> {
  const answer = await send(store, "GET", "/basket", { cookie });
  expect(answer.status, "status of GET /basket").toBe(200);
  return parseHtml(answer.body);
}

test("REQ_002_001_AC_1_add_sencha_gives_one_line", async ({ store }) => {
  const ids = readIds(store);
  const context = await playwrightRequest.newContext();
  try {
    expect((await context.storageState()).cookies, "cookies the context has").toEqual([]);
    const add = await context.post(`${store.url}/basket/add`, {
      form: { id: String(ids["Sencha"]) },
      maxRedirects: 0,
    });
    expect(add.status(), "status of the add").toBe(303);

    const page = parseHtml(await (await context.get(`${store.url}/basket`)).text());
    const lines = linesOf(page);
    expect(lines.map(lineName), "data-line values").toEqual(["Sencha"]);
    const line = lines[0];
    expect(headingText(line)).toBe("Sencha");
    expect(partText(line, "data-price")).toBe("189 CZK");
    expect(amountOf(line)).toBe("1");
    expect(partText(line, "data-sum")).toBe("189 CZK");
  } finally {
    await context.dispose();
  }
});

test("REQ_002_001_AC_2_two_sencha_one_teapot_two_lines", async ({ store }) => {
  const ids = readIds(store);
  const context = await playwrightRequest.newContext();
  try {
    expect((await context.storageState()).cookies, "cookies the context has").toEqual([]);
    for (const name of ["Sencha", "Sencha", "Cast-iron teapot"]) {
      const add = await context.post(`${store.url}/basket/add`, {
        form: { id: String(ids[name]) },
        maxRedirects: 0,
      });
      expect(add.status(), `status of the add of "${name}"`).toBe(303);
    }

    const page = parseHtml(await (await context.get(`${store.url}/basket`)).text());
    expect(linesOf(page).map(lineName), "data-line values, in order").toEqual(["Sencha", "Cast-iron teapot"]);
    const sencha = lineNamed(page, "Sencha");
    expect(amountOf(sencha), "Sencha amount").toBe("2");
    expect(partText(sencha, "data-sum"), "Sencha sum").toBe("378 CZK");
    const teapot = lineNamed(page, "Cast-iron teapot");
    expect(amountOf(teapot), "Cast-iron teapot amount").toBe("1");
    expect(partText(teapot, "data-sum"), "Cast-iron teapot sum").toBe("1290 CZK");
  } finally {
    await context.dispose();
  }
});

test("REQ_002_002_AC_1_one_add_button_per_product_in_stock", async ({ store }) => {
  const ids = readIds(store);
  const answer = await send(store, "GET", "/");
  expect(answer.status, "status of GET /").toBe(200);
  const page = parseHtml(answer.body);

  const addForms = (root: HtmlElement) => findAll(root, "form").filter((form) => form.attrs.action === "/basket/add");
  const articles = findAll(page, "article", "data-product");
  const inStock = articles.filter((article) => article.attrs["data-product"] !== "Da Hong Pao");
  expect(inStock.map((a) => a.attrs["data-product"]), "articles other than Da Hong Pao").toHaveLength(9);
  expect(inStock.map((a) => a.attrs["data-product"])).toEqual(
    expect.arrayContaining(["Cast-iron teapot", "Porcelain cup"]),
  );

  for (const article of inStock) {
    const name = article.attrs["data-product"];
    const forms = addForms(article);
    expect(forms.length, `forms with action "/basket/add" in "${name}"`).toBe(1);
    const form = forms[0];
    expect(form.attrs.method, `method of the add form in "${name}"`).toBe("post");
    const buttons = findAll(form, "button");
    expect(buttons.length, `buttons in the add form of "${name}"`).toBe(1);
    expect(textOf(buttons[0]).trim(), `button text in "${name}"`).toBe("Add to basket");
    const idInput = findAll(form, "input").find((input) => input.attrs.name === "id");
    expect(idInput?.attrs.type, `type of the id input in "${name}"`).toBe("hidden");
    expect(idInput?.attrs.value, `hidden id in "${name}"`).toBe(String(ids[name]));
  }

  const daHongPao = articles.find((article) => article.attrs["data-product"] === "Da Hong Pao");
  expect(daHongPao, 'an article data-product="Da Hong Pao"').toBeDefined();
  expect(addForms(daHongPao!).length, 'forms with action "/basket/add" in "Da Hong Pao"').toBe(0);
  expect(textOf(daHongPao!), 'the text of "Da Hong Pao"').not.toContain("Add to basket");

  expect(addForms(page).length, 'forms with action "/basket/add" on the page').toBe(9);
});

test("REQ_002_003_AC_1_add_out_of_stock_leaves_basket", async ({ store }) => {
  const ids = readIds(store);
  const add = await send(store, "POST", "/basket/add", {
    cookie: `${ids["Sencha"]}:1`,
    form: { id: String(ids["Da Hong Pao"]) },
  });
  expect(add.status, "status of the add").toBe(303);
  expect(add.location, "Location").toBe("/basket");
  const value = basketValue(add.setCookies);
  expect(value, "the basket cookie it sets").toBe(`${ids["Sencha"]}:1`);

  const page = await readBasketPage(store, value!);
  const lines = linesOf(page);
  expect(lines.map(lineName), "data-line values").toEqual(["Sencha"]);
  expect(amountOf(lines[0]), "Sencha amount").toBe("1");
  expect(lines.map(lineName)).not.toContain("Da Hong Pao");
});

test("REQ_002_004_AC_1_each_line_name_price_amount_sum", async ({ store }) => {
  const ids = readIds(store);
  const page = await readBasketPage(store, `${ids["Sencha"]}:2.${ids["Cast-iron teapot"]}:1`);

  const sencha = lineNamed(page, "Sencha");
  expect(headingText(sencha)).toBe("Sencha");
  expect(partText(sencha, "data-price")).toBe("189 CZK");
  expect(amountOf(sencha)).toBe("2");
  expect(partText(sencha, "data-sum")).toBe("378 CZK");

  const teapot = lineNamed(page, "Cast-iron teapot");
  expect(headingText(teapot)).toBe("Cast-iron teapot");
  expect(partText(teapot, "data-price")).toBe("1290 CZK");
  expect(amountOf(teapot)).toBe("1");
  expect(partText(teapot, "data-sum")).toBe("1290 CZK");

  for (const line of [sencha, teapot]) {
    const name = lineName(line);
    expect(findAll(line, "h3").length, `h3 in "${name}"`).toBe(1);
    expect(findAll(line, "p", "data-price").length, `p data-price in "${name}"`).toBe(1);
    expect(amountInputs(line).length, `input name="amount" in "${name}"`).toBe(1);
    expect(findAll(line, "p", "data-sum").length, `p data-sum in "${name}"`).toBe(1);
  }
});

test("REQ_002_005_AC_1_total_1668_no_shipping", async ({ store }) => {
  const ids = readIds(store);
  const page = await readBasketPage(store, `${ids["Sencha"]}:2.${ids["Cast-iron teapot"]}:1`);

  const totals = findAll(page, "p", "data-total");
  expect(totals.length, "p data-total elements").toBe(1);
  expect(textOf(totals[0]).trim()).toBe("1668 CZK");

  const body = findAll(page, "body")[0] ?? page;
  const text = textOf(body);
  for (const word of ["shipping", "Shipping", "delivery", "Delivery"]) {
    expect(text, `the body text holds "${word}"`).not.toContain(word);
  }
});

test("REQ_002_006_AC_1_set_eleven_gives_stock_ten", async ({ store }) => {
  const ids = readIds(store);
  const set = await send(store, "POST", "/basket/set", {
    cookie: `${ids["Sencha"]}:2`,
    form: { id: String(ids["Sencha"]), amount: "11" },
  });
  expect(set.status, "status of the set").toBe(303);
  const value = basketValue(set.setCookies);
  expect(value, "the basket cookie the set sets").toBeDefined();

  const sencha = lineNamed(await readBasketPage(store, value!), "Sencha");
  expect(amountOf(sencha), "Sencha amount").toBe("10");
  expect(partText(sencha, "data-sum"), "Sencha sum").toBe("1890 CZK");
});

test("REQ_002_006_AC_2_add_at_stock_stays_ten", async ({ store }) => {
  const ids = readIds(store);
  const add = await send(store, "POST", "/basket/add", {
    cookie: `${ids["Sencha"]}:10`,
    form: { id: String(ids["Sencha"]) },
  });
  expect(add.status, "status of the add").toBe(303);
  const value = basketValue(add.setCookies);
  expect(value, "the basket cookie the add sets").toBe(`${ids["Sencha"]}:10`);

  const sencha = lineNamed(await readBasketPage(store, value!), "Sencha");
  expect(amountOf(sencha), "Sencha amount").toBe("10");
});

test("REQ_002_007_AC_1_only_ten_in_stock_note", async ({ store }) => {
  const ids = readIds(store);
  const page = await readBasketPage(store, `${ids["Sencha"]}:10.${ids["Assam"]}:2`);

  const sencha = lineNamed(page, "Sencha");
  const notes = findAll(sencha, "p", "data-stock-note");
  expect(notes.length, "p data-stock-note in Sencha").toBe(1);
  expect(textOf(notes[0]).trim()).toBe("Only 10 in stock");

  const assam = lineNamed(page, "Assam");
  expect(findAll(assam, "p", "data-stock-note").length, "p data-stock-note in Assam").toBe(0);
  const text = textOf(assam);
  expect(text, "the Assam line text").not.toContain("in stock");
  expect(text, "the Assam line text").not.toContain("Out of stock");
});

test("REQ_002_008_AC_1_cookie_fifteen_shows_stock_ten", async ({ store }) => {
  const ids = readIds(store);
  const sencha = lineNamed(await readBasketPage(store, `${ids["Sencha"]}:15`), "Sencha");

  expect(amountOf(sencha), "Sencha amount").toBe("10");
  expect(partText(sencha, "data-sum"), "Sencha sum").toBe("1890 CZK");
  expect(partText(sencha, "data-stock-note"), "Sencha stock note").toBe("Only 10 in stock");
});

test("REQ_002_009_AC_1_out_of_stock_line_zero_sum", async ({ store }) => {
  const ids = readIds(store);
  const page = await readBasketPage(store, `${ids["Da Hong Pao"]}:2.${ids["Sencha"]}:1`);

  const daHongPao = lineNamed(page, "Da Hong Pao");
  expect(partText(daHongPao, "data-stock-note"), "Da Hong Pao stock note").toBe("Out of stock");
  expect(amountOf(daHongPao), "Da Hong Pao amount").toBe("0");
  expect(partText(daHongPao, "data-sum"), "Da Hong Pao sum").toBe("0 CZK");
  expect(partText(page, "data-total"), "the total").toBe("189 CZK");
});

test("REQ_002_010_AC_1_set_five_kept", async ({ store }) => {
  const ids = readIds(store);
  const set = await send(store, "POST", "/basket/set", {
    cookie: `${ids["Sencha"]}:2`,
    form: { id: String(ids["Sencha"]), amount: "5" },
  });
  expect(set.status, "status of the set").toBe(303);
  const value = basketValue(set.setCookies);
  expect(value, "the basket cookie the set sets").toBeDefined();

  const sencha = lineNamed(await readBasketPage(store, value!), "Sencha");
  expect(amountOf(sencha), "Sencha amount").toBe("5");
  expect(partText(sencha, "data-sum"), "Sencha sum").toBe("945 CZK");
});

test("REQ_002_011_AC_1_set_zero_takes_line_out", async ({ store }) => {
  const ids = readIds(store);
  const set = await send(store, "POST", "/basket/set", {
    cookie: `${ids["Sencha"]}:2.${ids["Cast-iron teapot"]}:1`,
    form: { id: String(ids["Sencha"]), amount: "0" },
  });
  expect(set.status, "status of the set").toBe(303);
  const value = basketValue(set.setCookies);
  expect(value, "the basket cookie the set sets").toBeDefined();

  const page = await readBasketPage(store, value!);
  expect(linesOf(page).map(lineName), "data-line values").toEqual(["Cast-iron teapot"]);
  expect(partText(page, "data-total"), "the total").toBe("1290 CZK");
});

test("REQ_002_012_AC_1_remove_teapot_line", async ({ store }) => {
  const ids = readIds(store);
  const cookie = `${ids["Sencha"]}:2.${ids["Cast-iron teapot"]}:1`;
  const teapot = lineNamed(await readBasketPage(store, cookie), "Cast-iron teapot");
  const removeForms = findAll(teapot, "form").filter((form) =>
    findAll(form, "button").some((button) => textOf(button).trim() === "Remove"),
  );
  expect(removeForms.length, 'forms with a "Remove" button in the Cast-iron teapot line').toBe(1);
  const form = removeForms[0];
  expect(form.attrs.action, "action of the Remove form").toBe("/basket/remove");
  const hiddenId = findAll(form, "input").find(
    (input) => input.attrs.name === "id" && input.attrs.type === "hidden",
  );
  expect(hiddenId?.attrs.value, "hidden id of the Remove form").toBe(String(ids["Cast-iron teapot"]));

  const remove = await send(store, "POST", form.attrs.action, { cookie, form: { id: hiddenId!.attrs.value } });
  expect(remove.status, "status of the remove").toBe(303);
  const value = basketValue(remove.setCookies);
  expect(value, "the basket cookie the remove sets").toBeDefined();

  const page = await readBasketPage(store, value!);
  expect(linesOf(page).map(lineName), "data-line values").toEqual(["Sencha"]);
  expect(partText(page, "data-total"), "the total").toBe("378 CZK");
});

test("REQ_002_013_AC_1_no_cookie_empty_basket", async ({ store }) => {
  const answer = await send(store, "GET", "/basket");
  expect(answer.status, "status of GET /basket").toBe(200);
  const page = parseHtml(answer.body);

  expect(textOf(page), "the page text").toContain("Your basket is empty");
  expect(findAll(page, "a").map((a) => a.attrs.href), "href of each a").toContain("/");
  expect(linesOf(page).length, "article data-line elements").toBe(0);
  expect(findAll(page, "p", "data-total").length, "p data-total elements").toBe(0);
});

test("REQ_002_013_AC_2_remove_last_line_empty", async ({ store }) => {
  const ids = readIds(store);
  const context = await playwrightRequest.newContext();
  try {
    const add = await context.post(`${store.url}/basket/add`, {
      form: { id: String(ids["Sencha"]) },
      maxRedirects: 0,
    });
    expect(add.status(), "status of the add").toBe(303);
    const remove = await context.post(`${store.url}/basket/remove`, {
      form: { id: String(ids["Sencha"]) },
      maxRedirects: 0,
    });
    expect(remove.status(), "status of the remove").toBe(303);

    const page = parseHtml(await (await context.get(`${store.url}/basket`)).text());
    expect(textOf(page), "the page text").toContain("Your basket is empty");
    expect(linesOf(page).length, "article data-line elements").toBe(0);
  } finally {
    await context.dispose();
  }
});

const basketLinks = (page: HtmlElement) => findAll(page, "a").filter((a) => a.attrs.href === "/basket");

test("REQ_002_014_AC_1_basket_zero_link_and_catalog_kept", async ({ store }) => {
  const page = parseHtml((await send(store, "GET", "/")).body);

  const links = basketLinks(page);
  expect(links.length, 'a elements with href "/basket"').toBe(1);
  expect(textOf(links[0]).trim(), "text of the basket link").toBe("Basket (0)");

  const sections = findAll(page, "section", "data-group");
  expect(sections.map((section) => section.attrs["data-group"]), "data-group values, in order").toEqual([
    "Green", "Black", "Oolong", "Herbal", "Teapots and cups",
  ]);
  expect(
    sections.map((section) => findAll(section, "article", "data-product").map((a) => a.attrs["data-product"])),
    "data-product values of each group, in order",
  ).toEqual([
    ["Gunpowder", "Sencha"],
    ["Assam", "Darjeeling"],
    ["Da Hong Pao", "Tieguanyin"],
    ["Chamomile", "Peppermint"],
    ["Cast-iron teapot", "Porcelain cup"],
  ]);
});

test("REQ_002_014_AC_2_basket_three_link", async ({ store }) => {
  const ids = readIds(store);
  const answer = await send(store, "GET", "/", { cookie: `${ids["Sencha"]}:2.${ids["Cast-iron teapot"]}:1` });
  const links = basketLinks(parseHtml(answer.body));
  expect(links.length, 'a elements with href "/basket"').toBe(1);
  expect(textOf(links[0]).trim(), "text of the basket link").toBe("Basket (3)");
});

test("REQ_002_015_AC_1_add_set_remove_answer_303_to_basket", async ({ store }) => {
  const ids = readIds(store);
  const sencha = String(ids["Sencha"]);
  const requests: [string, Record<string, string>][] = [
    ["/basket/add", { id: sencha }],
    ["/basket/set", { id: sencha, amount: "3" }],
    ["/basket/remove", { id: sencha }],
  ];
  for (const [address, form] of requests) {
    const answer = await send(store, "POST", address, { form });
    expect(answer.status, `status of POST ${address}`).toBe(303);
    expect(answer.location, `Location of POST ${address}`).toBe("/basket");
  }
});

/** The parts of a Set-Cookie value, split on ";" and trimmed. */
const cookieParts = (line: string) => line.split(";").map((part) => part.trim());

test("REQ_002_016_AC_1_cookie_attributes_max_age_7200", async ({ store }) => {
  const ids = readIds(store);
  const add = await send(store, "POST", "/basket/add", { form: { id: String(ids["Sencha"]) } });
  expect(add.setCookies.length, "Set-Cookie headers of the add").toBe(1);
  const [first, ...attributes] = cookieParts(add.setCookies[0]);
  expect(first, "the first part").toBe(`basket=${ids["Sencha"]}:1`);

  const lowered = attributes.map((part) => part.toLowerCase());
  for (const part of ["max-age=7200", "path=/", "httponly", "samesite=lax"]) {
    expect(lowered, "the other parts, lower case").toContain(part);
  }
  const maxAge = lowered.find((part) => part.startsWith("max-age="));
  expect(Number(maxAge!.slice("max-age=".length)), "Max-Age in s").toBe(7200);
});

test("REQ_002_017_AC_1_last_line_out_clears_cookie", async ({ store }) => {
  const ids = readIds(store);
  const remove = await send(store, "POST", "/basket/remove", {
    cookie: `${ids["Sencha"]}:1`,
    form: { id: String(ids["Sencha"]) },
  });
  expect(remove.status, "status of the remove").toBe(303);
  expect(remove.setCookies.length, "Set-Cookie headers of the remove").toBe(1);
  const parts = cookieParts(remove.setCookies[0]);
  expect(parts[0].split("=")[0], "the cookie name").toBe("basket");
  expect(parts.slice(1), "the other parts").toContain("Max-Age=0");
  expect(parts.slice(1), "the other parts").toContain("Path=/");
});

test("REQ_002_018_AC_1_no_cookie_but_basket", async ({ store }) => {
  const ids = readIds(store);
  const context = await playwrightRequest.newContext();
  try {
    expect((await context.storageState()).cookies, "cookies the context has").toEqual([]);
    const storePage = await context.get(`${store.url}/`);
    expect(setCookiesOf(storePage), "Set-Cookie headers of GET /").toEqual([]);

    const add = await context.post(`${store.url}/basket/add`, {
      form: { id: String(ids["Sencha"]) },
      maxRedirects: 0,
    });
    const addCookies = setCookiesOf(add);
    expect(addCookies.length, "Set-Cookie headers of the add").toBe(1);
    expect(addCookies[0].split("=")[0], "the name of the cookie the add sets").toBe("basket");

    const basketPage = await context.get(`${store.url}/basket`);
    expect(setCookiesOf(basketPage), "Set-Cookie headers of GET /basket").toEqual([]);
  } finally {
    await context.dispose();
  }
});

test("REQ_002_019_AC_1_full_basket_cookie_under_4096_bytes", async ({ store }) => {
  const ids = readIds(store);
  const names = [
    "Gunpowder", "Sencha", "Assam", "Darjeeling", "Tieguanyin",
    "Chamomile", "Peppermint", "Cast-iron teapot", "Porcelain cup",
  ];
  for (const name of names) expect(ids[name], `the id of "${name}"`).toEqual(expect.any(Number));

  const context = await playwrightRequest.newContext();
  try {
    let last: APIResponse | undefined;
    for (const name of names) {
      last = await context.post(`${store.url}/basket/set`, {
        form: { id: String(ids[name]), amount: "10" },
        maxRedirects: 0,
      });
      expect(last.status(), `status of the set of "${name}"`).toBe(303);
    }

    const setCookies = setCookiesOf(last!);
    const value = basketValue(setCookies);
    expect(value?.split("."), "pairs of the basket cookie the last set sets").toEqual(
      names.map((name) => `${ids[name]}:10`),
    );
    const line = `Set-Cookie: ${setCookies.find((cookie) => cookie.startsWith("basket="))}`;
    expect(Buffer.byteLength(line, "utf8"), "bytes of the whole Set-Cookie line").toBeLessThan(4096);
  } finally {
    await context.dispose();
  }
});

test("REQ_002_020_AC_1_basket_survives_restart", async () => {
  test.setTimeout(60_000);
  const folder = mkdtempSync(path.join(tmpdir(), "kettlebird-"));
  const dataFile = path.join(folder, "kettlebird.db");
  const runs: NpmStart[] = [];
  const startReady = async (): Promise<string> => {
    const port = await freePort();
    const url = `http://localhost:${port}`;
    const run = npmStart({ PORT: String(port), DATA_FILE: dataFile });
    runs.push(run);
    const ok = await run.firstOk(`${url}/`, 5_000);
    if (ok === undefined) throw new Error(`${url}/ did not answer 200 within 5 s. ${run.describe()}`);
    return url;
  };

  try {
    const firstUrl = await startReady();
    const ids = readIds({ dataFile });

    const context = await playwrightRequest.newContext();
    let value: string | undefined;
    try {
      for (const name of ["Sencha", "Sencha", "Cast-iron teapot"]) {
        const add = await context.post(`${firstUrl}/basket/add`, {
          form: { id: String(ids[name]) },
          maxRedirects: 0,
        });
        expect(add.status(), `status of the add of "${name}"`).toBe(303);
        value = basketValue(setCookiesOf(add));
      }
    } finally {
      await context.dispose();
    }
    expect(value, "the basket cookie the last add sets").toBeDefined();

    const stoppedMs = await runs[0].stopWithSigint(5_000);
    if (stoppedMs === undefined) {
      throw new Error(`the store did not exit within 5 s of SIGINT. ${runs[0].describe()}`);
    }

    const secondUrl = await startReady();
    const page = await readBasketPage({ url: secondUrl } as RunningStore, value!);
    expect(amountOf(lineNamed(page, "Sencha")), "Sencha amount").toBe("2");
    expect(amountOf(lineNamed(page, "Cast-iron teapot")), "Cast-iron teapot amount").toBe("1");
    expect(partText(page, "data-total"), "the total").toBe("1668 CZK");
  } finally {
    for (const run of runs) await run.kill();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("REQ_002_021_AC_1_price_of_now_after_change", async () => {
  test.setTimeout(60_000);
  const folder = mkdtempSync(path.join(tmpdir(), "kettlebird-"));
  const dataFile = path.join(folder, "kettlebird.db");
  const runs: NpmStart[] = [];
  const startReady = async (): Promise<string> => {
    const port = await freePort();
    const url = `http://localhost:${port}`;
    const run = npmStart({ PORT: String(port), DATA_FILE: dataFile });
    runs.push(run);
    const ok = await run.firstOk(`${url}/`, 5_000);
    if (ok === undefined) throw new Error(`${url}/ did not answer 200 within 5 s. ${run.describe()}`);
    return url;
  };

  try {
    const firstUrl = await startReady();
    const ids = readIds({ dataFile });
    const cookie = `${ids["Sencha"]}:2`;

    const before = lineNamed(await readBasketPage({ url: firstUrl } as RunningStore, cookie), "Sencha");
    expect(partText(before, "data-price"), "Sencha price before").toBe("189 CZK");
    expect(partText(before, "data-sum"), "Sencha sum before").toBe("378 CZK");

    const stoppedMs = await runs[0].stopWithSigint(5_000);
    if (stoppedMs === undefined) {
      throw new Error(`the store did not exit within 5 s of SIGINT. ${runs[0].describe()}`);
    }

    const database = new DatabaseSync(dataFile);
    try {
      const result = database.prepare("UPDATE products SET price_czk = 199 WHERE name = 'Sencha'").run();
      expect(Number(result.changes), "rows the UPDATE changes").toBe(1);
    } finally {
      database.close();
    }

    const secondUrl = await startReady();
    const after = lineNamed(await readBasketPage({ url: secondUrl } as RunningStore, cookie), "Sencha");
    expect(partText(after, "data-price"), "Sencha price after").toBe("199 CZK");
    expect(partText(after, "data-sum"), "Sencha sum after").toBe("398 CZK");
  } finally {
    for (const run of runs) await run.kill();
    rmSync(folder, { recursive: true, force: true });
  }
});

/** Checks that no product of the data file has the id 999. */
function expectNo999(ids: Record<string, number>): void {
  expect(Object.values(ids), "ids of the products in the data file").not.toContain(999);
}

test("REQ_002_022_AC_1_unknown_id_left_out", async ({ store }) => {
  const ids = readIds(store);
  expectNo999(ids);
  const cookie = `${ids["Sencha"]}:1.999:1`;

  const basketPage = await readBasketPage(store, cookie);
  expect(linesOf(basketPage).map(lineName), "data-line values").toEqual(["Sencha"]);

  const storePage = parseHtml((await send(store, "GET", "/", { cookie })).body);
  const links = basketLinks(storePage);
  expect(links.length, 'a elements with href "/basket"').toBe(1);
  expect(textOf(links[0]).trim(), "text of the basket link").toBe("Basket (1)");
});

test("REQ_002_023_AC_1_unreadable_cookie_is_empty", async ({ store }) => {
  const basket = await send(store, "GET", "/basket", { cookie: "hello" });
  const storeAnswer = await send(store, "GET", "/", { cookie: "hello" });
  expect(basket.status, "status of GET /basket").toBe(200);
  expect(storeAnswer.status, "status of GET /").toBe(200);

  const basketPage = parseHtml(basket.body);
  expect(textOf(basketPage), "the basket page text").toContain("Your basket is empty");
  expect(linesOf(basketPage).length, "article data-line elements").toBe(0);

  const links = basketLinks(parseHtml(storeAnswer.body));
  expect(links.length, 'a elements with href "/basket"').toBe(1);
  expect(textOf(links[0]).trim(), "text of the basket link").toBe("Basket (0)");
});

test("REQ_002_024_AC_1_bad_id_or_amount_400", async ({ store }) => {
  const ids = readIds(store);
  expectNo999(ids);
  const sencha = String(ids["Sencha"]);
  const cookie = `${sencha}:1`;
  const requests: [string, Record<string, string>][] = [
    ["/basket/add", { id: "999" }],
    ["/basket/set", { id: sencha, amount: "-1" }],
    ["/basket/set", { id: sencha, amount: "abc" }],
  ];
  for (const [address, form] of requests) {
    const what = `POST ${address} ${new URLSearchParams(form).toString()}`;
    const answer = await send(store, "POST", address, { cookie, form });
    expect(answer.status, `status of ${what}`).toBe(400);
    expect(findAll(parseHtml(answer.body), "a").map((a) => a.attrs.href), `href of each a of ${what}`).toContain("/");
    expect(answer.setCookies, `Set-Cookie headers of ${what}`).toEqual([]);
  }

  const page = await readBasketPage(store, cookie);
  expect(linesOf(page).map(lineName), "data-line values").toEqual(["Sencha"]);
  expect(amountOf(lineNamed(page, "Sencha")), "Sencha amount").toBe("1");
});

test("REQ_002_025_AC_1_body_over_1024_bytes_413", async ({ store }) => {
  const ids = readIds(store);
  const cookie = `${ids["Sencha"]}:1`;
  const start = `id=${ids["Sencha"]}&pad=`;
  const body = start + "x".repeat(1025 - Buffer.byteLength(start, "utf8"));
  expect(Buffer.byteLength(body, "utf8"), "bytes of the body sent").toBe(1025);
  expect(Buffer.byteLength(body, "utf8"), "bytes of the body sent").toBeGreaterThan(1024);

  const context = await playwrightRequest.newContext();
  try {
    const answer = await context.fetch(`${store.url}/basket/add`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie: `basket=${cookie}` },
      data: body,
      maxRedirects: 0,
    });
    expect(answer.status(), "status of the add").toBe(413);
    expect(setCookiesOf(answer), "Set-Cookie headers of the add").toEqual([]);
  } finally {
    await context.dispose();
  }

  const page = await readBasketPage(store, cookie);
  expect(linesOf(page).map(lineName), "data-line values").toEqual(["Sencha"]);
  expect(amountOf(lineNamed(page, "Sencha")), "Sencha amount").toBe("1");
});

test("REQ_002_026_AC_1_basket_page_200_html", async ({ store }) => {
  const context = await playwrightRequest.newContext();
  try {
    expect((await context.storageState()).cookies, "cookies the context has").toEqual([]);
    const answer = await context.get(`${store.url}/basket`);
    expect(answer.status(), "status of GET /basket").toBe(200);
    expect(answer.headers()["content-type"], "Content-Type of GET /basket").toBe("text/html; charset=utf-8");
  } finally {
    await context.dispose();
  }
});

test("REQ_002_027_AC_1_unknown_address_or_method_404", async ({ store }) => {
  const requests: ["GET" | "POST", string, Record<string, string> | undefined][] = [
    ["GET", "/products/sencha", undefined],
    ["GET", "/search?q=sencha", undefined],
    ["GET", "/basket/clear", undefined],
    ["POST", "/", { id: "1" }],
    ["GET", "/basket/add", undefined],
  ];
  for (const [method, address, form] of requests) {
    const answer = await send(store, method, address, { form });
    expect(answer.status, `status of ${method} ${address}`).toBe(404);
  }
});
