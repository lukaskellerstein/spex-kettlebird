// The store page of 001-store-catalog (contract store-page.md), read over HTTP: the
// HTML the store sends is what a visitor sees (D8), so no browser is needed.

import { request as playwrightRequest, type APIRequestContext } from "@playwright/test";
import { closest, findAll, hasAttr, parseHtml, textOf, type HtmlElement } from "./support/html";
import { expect, test, type RunningStore } from "./support/store";

const SEED_NAMES = [
  "Gunpowder", "Sencha", "Assam", "Darjeeling", "Da Hong Pao",
  "Tieguanyin", "Chamomile", "Peppermint", "Cast-iron teapot", "Porcelain cup",
];

const GROUPS = ["Green", "Black", "Oolong", "Herbal", "Teapots and cups"];

async function readStorePage(request: APIRequestContext, store: RunningStore) {
  const response = await request.get(`${store.url}/`);
  return parseHtml(await response.text());
}

const sectionsOf = (root: HtmlElement) => findAll(root, "section", "data-group");
const articlesOf = (root: HtmlElement) => findAll(root, "article", "data-product");
const productOf = (article: HtmlElement) => article.attrs["data-product"];

function sectionNamed(page: HtmlElement, group: string): HtmlElement {
  const sections = sectionsOf(page);
  expect(sections.map((s) => s.attrs["data-group"]), `a section data-group="${group}"`).toContain(group);
  return sections.find((s) => s.attrs["data-group"] === group)!;
}

function articleNamed(page: HtmlElement, name: string): HtmlElement {
  const articles = articlesOf(page);
  expect(articles.map(productOf), `an article data-product="${name}"`).toContain(name);
  return articles.find((a) => productOf(a) === name)!;
}

/** The trimmed text of the first <p> with this attribute in the article. */
function partText(article: HtmlElement | undefined, attr: string): string | undefined {
  const part = article && findAll(article, "p", attr)[0];
  return part ? textOf(part).trim() : undefined;
}

test("REQ_001_001_AC_1_store_page_answers_200_html_with_all_products", async ({ store }) => {
  const context = await playwrightRequest.newContext();
  try {
    expect((await context.storageState()).cookies, "cookies the request sends").toEqual([]);
    const response = await context.get(`${store.url}/`);

    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("text/html; charset=utf-8");
    const body = await response.text();
    for (const name of SEED_NAMES) expect(body, `the body holds "${name}"`).toContain(name);
  } finally {
    await context.dispose();
  }
});

test("REQ_001_002_AC_1_one_main_heading_kettlebird", async ({ request, store }) => {
  const page = await readStorePage(request, store);

  const headings = findAll(page, "h1");
  expect(headings.length, "h1 elements").toBe(1);
  expect(textOf(headings[0]).trim()).toBe("Kettlebird");
});

test("REQ_001_003_AC_1_five_groups_in_order_two_products_each", async ({ request, store }) => {
  const sections = sectionsOf(await readStorePage(request, store));

  expect(sections.map((s) => s.attrs["data-group"]), "data-group values").toEqual(GROUPS);
  expect(
    sections.map((s) => {
      const h2 = findAll(s, "h2")[0];
      return h2 ? textOf(h2).trim() : null;
    }),
    "h2 texts",
  ).toEqual(GROUPS);
  expect(sections.map((s) => articlesOf(s).length), "articles in each section").toEqual([2, 2, 2, 2, 2]);
});

test("REQ_001_004_AC_1_each_product_in_its_group_once", async ({ request, store }) => {
  const page = await readStorePage(request, store);

  const expected: Record<string, string[]> = {
    Green: ["Gunpowder", "Sencha"],
    Black: ["Assam", "Darjeeling"],
    Oolong: ["Da Hong Pao", "Tieguanyin"],
    Herbal: ["Chamomile", "Peppermint"],
    "Teapots and cups": ["Cast-iron teapot", "Porcelain cup"],
  };
  for (const [group, names] of Object.entries(expected)) {
    const products = articlesOf(sectionNamed(page, group)).map(productOf);
    expect(new Set(products), `products in "${group}"`).toEqual(new Set(names));
  }
  const all = articlesOf(page).map(productOf);
  expect(all, "article data-product elements on the page").toHaveLength(10);
  for (const name of SEED_NAMES) {
    expect(all.filter((p) => p === name), `articles of "${name}"`).toHaveLength(1);
  }
});

test("REQ_001_005_AC_1_products_a_to_z_in_each_group", async ({ request, store }) => {
  const page = await readStorePage(request, store);

  const products = (group: string) => articlesOf(sectionNamed(page, group)).map(productOf);
  expect(products("Green")).toEqual(["Gunpowder", "Sencha"]);
  expect(products("Black")).toEqual(["Assam", "Darjeeling"]);
  expect(products("Oolong")).toEqual(["Da Hong Pao", "Tieguanyin"]);
  expect(products("Herbal")).toEqual(["Chamomile", "Peppermint"]);
  expect(products("Teapots and cups")).toEqual(["Cast-iron teapot", "Porcelain cup"]);
});

test("REQ_001_006_AC_1_one_photo_per_product_alt_is_name", async ({ request, store }) => {
  const page = await readStorePage(request, store);

  const articles = articlesOf(page);
  expect(articles.map(productOf), "article data-product elements").toHaveLength(10);
  for (const article of articles) {
    const name = productOf(article);
    const images = findAll(article, "img");
    expect(images.length, `img elements in "${name}"`).toBe(1);
    expect(images[0]?.attrs.alt, `alt of the img in "${name}"`).toBe(name);
    expect(images[0]?.attrs.src ?? "(no src)", `src of the img in "${name}"`).toMatch(/^\/photos\//);
  }
  expect(findAll(articleNamed(page, "Sencha"), "img")[0]?.attrs.alt).toBe("Sencha");
  expect(findAll(articleNamed(page, "Cast-iron teapot"), "img")[0]?.attrs.alt).toBe("Cast-iron teapot");
});

test("REQ_001_007_AC_1_each_photo_answers_200_image", async ({ request, store }) => {
  const page = await readStorePage(request, store);

  const sources = articlesOf(page).flatMap((a) => findAll(a, "img").map((img) => img.attrs.src ?? ""));
  expect(sources, "src values of the photos").toHaveLength(10);
  expect(new Set(sources).size, "different src values").toBe(10);
  for (const src of sources) {
    const response = await request.get(`${store.url}${src}`);
    expect(response.status(), `status of GET ${src}`).toBe(200);
    expect(response.headers()["content-type"] ?? "(none)", `Content-Type of ${src}`).toMatch(/^image\//);
    expect((await response.body()).length, `bytes in the body of ${src}`).toBeGreaterThanOrEqual(1);
  }
});

test("REQ_001_008_AC_1_short_text_of_each_product", async ({ request, store }) => {
  const page = await readStorePage(request, store);

  const expected: Record<string, string> = {
    Sencha: "Steamed green tea from Japan, fresh and grassy, with a sweet finish. A 100 g pack.",
    Gunpowder:
      "Green tea from China, rolled into small pellets that open in the cup. Full and a little smoky. A 100 g pack.",
    Assam: "Strong black tea from India, malty and dark, good with milk. A 100 g pack.",
    Darjeeling: "Light black tea from the hills of India, with a taste of muscat grapes. A 100 g pack.",
    Tieguanyin: "Rolled oolong from Fujian, China, floral and creamy. A 100 g pack.",
    "Da Hong Pao": "Roasted oolong from the Wuyi mountains of China, deep, with a mineral finish. A 100 g pack.",
    Chamomile: "Whole chamomile flowers, mild and calm, with no caffeine. A 100 g pack.",
    Peppermint: "Dried peppermint leaves, cool and bright, with no caffeine. A 100 g pack.",
    "Cast-iron teapot": "A black cast-iron teapot for 0.8 litres, with a steel strainer inside.",
    "Porcelain cup": "A white porcelain cup for 200 ml, with no handle.",
  };
  const articles = articlesOf(page);
  const shown = Object.fromEntries(
    Object.keys(expected).map((name) => [name, partText(articles.find((a) => productOf(a) === name), "data-text")]),
  );
  expect(shown, "the short text of each product").toEqual(expected);
  for (const article of articles) {
    expect(findAll(article, "p", "data-text").length, `p data-text in "${productOf(article)}"`).toBe(1);
  }
});

test("REQ_001_009_AC_1_price_in_whole_czk", async ({ request, store }) => {
  const page = await readStorePage(request, store);

  const expected: Record<string, string> = {
    Sencha: "189 CZK",
    Peppermint: "109 CZK",
    "Da Hong Pao": "349 CZK",
    "Cast-iron teapot": "1290 CZK",
    Gunpowder: "149 CZK",
    Assam: "159 CZK",
    Darjeeling: "249 CZK",
    Tieguanyin: "229 CZK",
    Chamomile: "119 CZK",
    "Porcelain cup": "199 CZK",
  };
  const articles = articlesOf(page);
  const shown = Object.fromEntries(
    Object.keys(expected).map((name) => [name, partText(articles.find((a) => productOf(a) === name), "data-price")]),
  );
  expect(shown, "the price of each product").toEqual(expected);
  for (const [name, price] of Object.entries(shown)) {
    expect(price ?? "(no price)", `the price of "${name}"`).toMatch(/^[0-9]+ CZK$/);
  }
  for (const article of articles) {
    expect(findAll(article, "p", "data-price").length, `p data-price in "${productOf(article)}"`).toBe(1);
  }
});

test("REQ_001_010_AC_1_in_stock_without_count", async ({ request, store }) => {
  const page = await readStorePage(request, store);

  const sencha = articleNamed(page, "Sencha");
  expect(partText(sencha, "data-stock")).toBe("In stock");
  const rest = textOf(sencha, (e) => e.tag === "p" && (hasAttr(e, "data-text") || hasAttr(e, "data-price")));
  expect(rest, "the Sencha article without its short text and price").not.toMatch(/[0-9]/);

  const articles = articlesOf(page);
  expect(articles.map(productOf), "article data-product elements").toHaveLength(10);
  const inStock = articles.filter((a) => partText(a, "data-stock") === "In stock").map(productOf);
  expect(inStock.sort(), 'articles that show "In stock"').toEqual(
    SEED_NAMES.filter((name) => name !== "Da Hong Pao").sort(),
  );
});

test("REQ_001_011_AC_1_da_hong_pao_out_of_stock", async ({ request, store }) => {
  const page = await readStorePage(request, store);

  const article = articleNamed(page, "Da Hong Pao");
  expect(closest(article, "section", "data-group")?.attrs["data-group"], "the section that holds it").toBe("Oolong");
  const images = findAll(article, "img");
  expect(images.length, "img elements").toBe(1);
  expect(images[0]?.attrs.alt).toBe("Da Hong Pao");
  expect(images[0]?.attrs.src ?? "(no src)").toMatch(/^\/photos\//);
  expect(partText(article, "data-text")).toBe(
    "Roasted oolong from the Wuyi mountains of China, deep, with a mineral finish. A 100 g pack.",
  );
  expect(partText(article, "data-price")).toBe("349 CZK");
  expect(partText(article, "data-stock")).toBe("Out of stock");

  const outOfStock = articlesOf(page).filter((a) => partText(a, "data-stock") === "Out of stock").map(productOf);
  expect(outOfStock, 'articles that show "Out of stock"').toEqual(["Da Hong Pao"]);
});

test("REQ_001_017_AC_1_unknown_addresses_answer_404", async ({ request, store }) => {
  for (const address of ["/products/sencha", "/search?q=sencha", "/basket"]) {
    const response = await request.get(`${store.url}${address}`);
    expect(response.status(), `status of GET ${address}`).toBe(404);
  }
});
