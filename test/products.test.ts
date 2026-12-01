import { test } from "node:test";
import assert from "node:assert/strict";
import { addProduct, hiddenField, loggedIn, makeTestApp, stockOf, type Client } from "./helpers.ts";
import { getProduct, listAllProducts } from "../src/catalog.ts";
import { detectImageType } from "../src/admin/productPages.ts";
import { getOrderByPaymentRef } from "../src/orders.ts";
import { expireOrders } from "../src/jobs.ts";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

function productForm(csrf: string, fields: Record<string, string>, photo?: File): FormData {
  const f = new FormData();
  f.set("_csrf", csrf);
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  if (photo) f.set("photo", photo);
  return f;
}

test("image type is checked by its first bytes", () => {
  assert.equal(detectImageType(PNG), "image/png");
  assert.equal(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), "image/jpeg");
  assert.equal(detectImageType(Buffer.from("RIFF\0\0\0\0WEBPVP8 ")), "image/webp");
  assert.equal(detectImageType(Buffer.from("<svg onload=alert(1)>")), null);
});

test("add a tea with three sizes and a photo; it shows in the store with a size picker", async () => {
  const t = makeTestApp();
  const { c, csrf } = await loggedIn(t);
  const res = await c.post(
    "/admin/products/new",
    productForm(
      csrf,
      {
        name: "Sencha Kirishima",
        kind: "green",
        description: "Sweet and grassy.",
        price_50: "4.90",
        stock_50: "12",
        price_100: "8,50",
        stock_100: "0",
        price_250: "18",
        stock_250: "3",
      },
      new File([PNG], "tea.png", { type: "image/png" }),
    ),
  );
  assert.equal(res.status, 303);
  const id = Number(res.headers.get("location")!.match(/\/admin\/products\/(\d+)/)![1]);
  const p = getProduct(t.db, id)!;
  assert.deepEqual(
    p.variants.map((v) => [v.sizeGrams, v.priceCents, v.stock]),
    [
      [50, 490, 12],
      [100, 850, 0],
      [250, 1800, 3],
    ],
  );
  assert.ok(p.imageId);
  const img = await c.get(`/images/${p.imageId}`);
  assert.equal(img.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);

  const shopper = t.client();
  const home = await shopper.page("/");
  assert.match(home, /Sencha Kirishima[\s\S]*from €4\.90/);
  const page = await shopper.page(`/products/${p.slug}`);
  assert.match(page, /50 g · <strong>€4\.90<\/strong>/);
  assert.match(page, /100 g · <strong>€8\.50<\/strong>[\s\S]*Out of stock/);
  assert.match(page, new RegExp(`value="${p.variants[1]!.id}"\\s+disabled`), "the empty size cannot be picked");
});

test("a tea can skip a size; a teapot has one price and no sizes", async () => {
  const t = makeTestApp();
  const { c, csrf } = await loggedIn(t);
  await c.post("/admin/products/new", productForm(csrf, { name: "Lapsang", kind: "black", price_100: "9", stock_100: "5" }));
  await c.post("/admin/products/new", productForm(csrf, { name: "Kyusu Teapot", kind: "teaware", price_none: "45", stock_none: "2", price_50: "1" }));
  const [lapsang, pot] = ["Lapsang", "Kyusu Teapot"].map((n) => listAllProducts(t.db).find((p) => p.name === n)!);
  assert.deepEqual(lapsang!.variants.map((v) => v.sizeGrams), [100]);
  assert.deepEqual(pot!.variants.map((v) => [v.sizeGrams, v.priceCents, v.stock]), [[null, 4500, 2]]);
  const page = await t.client().page(`/products/${pot!.slug}`);
  assert.doesNotMatch(page, /<legend>Size<\/legend>/);
  assert.match(page, /€45\.00/);
});

test("form errors are shown and nothing is saved", async () => {
  const t = makeTestApp();
  const { c, csrf } = await loggedIn(t);
  let res = await c.post("/admin/products/new", productForm(csrf, { name: "", kind: "green" }));
  assert.equal(res.status, 422);
  let text = await res.text();
  assert.match(text, /Give the product a name/);
  assert.match(text, /at least one size/);

  res = await c.post("/admin/products/new", productForm(csrf, { name: "Bad", kind: "teaware", price_none: "abc", stock_none: "1" }));
  assert.match(await res.text(), /must be a number like 8\.50/);

  res = await c.post(
    "/admin/products/new",
    productForm(csrf, { name: "Pic", kind: "teaware", price_none: "5", stock_none: "1" }, new File(["<svg></svg>"], "x.png", { type: "image/png" })),
  );
  assert.equal(res.status, 422);
  text = await res.text();
  assert.match(text, /must be a JPEG, PNG or WebP/);
  assert.match(text, /value="Pic"/, "typed values stay");
  assert.equal(listAllProducts(t.db).length, 0);
});

test("edit text, price and stock; hide and show again", async () => {
  const t = makeTestApp();
  const pot = addProduct(t.db, { name: "Cup", priceCents: 800, stock: 4 });
  const { c, csrf } = await loggedIn(t);
  const edit = await c.page(`/admin/products/${pot.id}`);
  assert.match(edit, /name="price_none" value="8\.00"/);

  const res = await c.post(
    `/admin/products/${pot.id}`,
    productForm(csrf, { name: "Glass Cup", kind: "teaware", description: "Holds 200 ml.", price_none: "9.50", stock_none: "7" }),
  );
  assert.equal(res.status, 303);
  const p = getProduct(t.db, pot.id)!;
  assert.equal(p.name, "Glass Cup");
  assert.equal(p.slug, pot.slug, "the address in the store stays the same");
  assert.deepEqual([p.variants[0]!.id, p.variants[0]!.priceCents, p.variants[0]!.stock], [pot.variantIds[0], 950, 7]);

  await c.post(`/admin/products/${pot.id}/visibility`, { _csrf: csrf, hidden: "1" });
  assert.equal(getProduct(t.db, pot.id)!.hidden, true);
  assert.equal((await t.client().get(`/products/${pot.slug}`)).status, 404);
  assert.match(await c.page("/admin/products"), /Glass Cup<\/a> <span class="badge hidden">hidden/);

  await c.post(`/admin/products/${pot.id}/visibility`, { _csrf: csrf, hidden: "0" });
  assert.equal((await t.client().get(`/products/${pot.slug}`)).status, 200);
});

test("changing a tea into teaware replaces its sizes with one price", async () => {
  const t = makeTestApp();
  const tea = addProduct(t.db, { name: "Mistake", kind: "herbal", variants: [{ sizeGrams: 50, priceCents: 300, stock: 1 }, { sizeGrams: 100, priceCents: 500, stock: 1 }] });
  const { c, csrf } = await loggedIn(t);
  await c.post(`/admin/products/${tea.id}`, productForm(csrf, { name: "Mistake", kind: "teaware", price_none: "20", stock_none: "1" }));
  assert.deepEqual(getProduct(t.db, tea.id)!.variants.map((v) => v.sizeGrams), [null]);
});

test("each size has its own stock through checkout", async () => {
  const t = makeTestApp();
  const tea = addProduct(t.db, {
    name: "Assam",
    kind: "black",
    variants: [
      { sizeGrams: 50, priceCents: 400, stock: 5 },
      { sizeGrams: 250, priceCents: 1500, stock: 1 },
    ],
  });
  const [small, big] = tea.variantIds as [number, number];
  const c = t.client();
  await c.post("/basket/add", { variant: small, quantity: 2 });
  await c.post("/basket/add", { variant: big, quantity: 1 });
  const basket = await c.page("/basket");
  assert.match(basket, /Assam, 50 g/);
  assert.match(basket, /Assam, 250 g/);
  const res = await c.post("/checkout", { name: "Ada", email: "ada@example.com", addressLine1: "1 Lane", postalCode: "1", city: "X" });
  assert.equal(stockOf(t.db, small), 3);
  assert.equal(stockOf(t.db, big), 0);
  const ref = res.headers.get("location")!.split("/fake-pay/")[1]!;
  const order = getOrderByPaymentRef(t.db, ref)!;
  assert.deepEqual(
    order.lines.map((l) => [l.sizeGrams, l.quantity, l.unitPriceCents]),
    [
      [50, 2, 400],
      [250, 1, 1500],
    ],
  );
});

test("shipping settings change the basket at once", async () => {
  const t = makeTestApp();
  const cup = addProduct(t.db, { name: "Cup", priceCents: 1000, stock: 9 });
  const { c, csrf } = await loggedIn(t);
  assert.match(await c.page("/admin/settings"), /value="4\.90"/);
  const bad = await c.post("/admin/settings", { _csrf: csrf, rate: "x", freeFrom: "" });
  assert.equal(bad.status, 422);
  await c.post("/admin/settings", { _csrf: csrf, rate: "6.50", freeFrom: "" });
  const shopper = t.client();
  await shopper.post("/basket/add", { variant: cup.variantIds[0]!, quantity: 9 });
  const page = await shopper.page("/basket");
  assert.match(page, /€6\.50/);
  assert.match(page, /€96\.50/, "90 + 6.50: no free shipping any more");
});

/** A shopper orders and goes to the payment page. The order holds the stock until it expires. */
async function placeOrder(shopper: Client, variant: number, quantity: number): Promise<void> {
  await shopper.post("/basket/add", { variant, quantity });
  const res = await shopper.post("/checkout", { name: "Ada", email: "ada@example.com", addressLine1: "1 Lane", postalCode: "1", city: "X" });
  assert.equal(res.status, 303);
}

test("saving a product keeps the stock that orders took or gave back while the form was open", async () => {
  const t = makeTestApp();
  const cup = addProduct(t.db, { name: "Cup", priceCents: 1000, stock: 5 });
  const [variant] = cup.variantIds as [number];
  const { c, csrf } = await loggedIn(t);
  const unchanged = (shown: string) =>
    productForm(csrf, { name: "Cup", kind: "teaware", price_none: "10.00", stock_none: shown, stock_shown_none: shown });

  // The owner opens the form (5). An order holds 2. The owner saves without a change.
  let page = await c.page(`/admin/products/${cup.id}`);
  assert.equal(hiddenField(page, "stock_shown_none"), "5");
  await placeOrder(t.client(), variant, 2);
  assert.equal(stockOf(t.db, variant), 3);
  let res = await c.post(`/admin/products/${cup.id}`, unchanged("5"));
  assert.equal(stockOf(t.db, variant), 3, "the 2 that the order holds are not sold again");
  assert.equal(res.headers.get("location"), `/admin/products/${cup.id}?msg=stock-moved`);
  page = await c.page(res.headers.get("location")!);
  assert.match(page, /Orders changed the stock while this page was open/);
  assert.equal(hiddenField(page, "stock_none"), "3");

  // The owner opens the form (3). The order expires and gives 2 back. The owner saves without a change.
  page = await c.page(`/admin/products/${cup.id}`);
  t.advanceMinutes(60);
  await expireOrders(t.deps);
  assert.equal(stockOf(t.db, variant), 5);
  await c.post(`/admin/products/${cup.id}`, unchanged(hiddenField(page, "stock_shown_none")));
  assert.equal(stockOf(t.db, variant), 5, "the 2 that came back do not vanish");

  // Nothing changed while the form was open: a plain save.
  res = await c.post(
    `/admin/products/${cup.id}`,
    productForm(csrf, { name: "Cup", kind: "teaware", price_none: "10.00", stock_none: "8", stock_shown_none: "5" }),
  );
  assert.equal(stockOf(t.db, variant), 8);
  assert.equal(res.headers.get("location"), `/admin/products/${cup.id}?msg=saved`);
});

test("a restock adds to the stock that orders left; a size set to 0 stays at 0", async () => {
  const t = makeTestApp();
  const tea = addProduct(t.db, {
    name: "Assam",
    kind: "black",
    variants: [
      { sizeGrams: 50, priceCents: 400, stock: 5 },
      { sizeGrams: 100, priceCents: 700, stock: 4 },
    ],
  });
  const [small, big] = tea.variantIds as [number, number];
  const { c, csrf } = await loggedIn(t);
  const page = await c.page(`/admin/products/${tea.id}`);
  const shown = { stock_shown_50: hiddenField(page, "stock_shown_50"), stock_shown_100: hiddenField(page, "stock_shown_100") };
  assert.deepEqual(shown, { stock_shown_50: "5", stock_shown_100: "4" });

  await placeOrder(t.client(), small, 2);
  assert.equal(stockOf(t.db, small), 3);
  // 10 packs of 50 g arrived. The owner saw 5, so the owner types 15.
  await c.post(
    `/admin/products/${tea.id}`,
    productForm(csrf, { name: "Assam", kind: "black", price_50: "4.00", stock_50: "15", price_100: "7.00", stock_100: "4", ...shown }),
  );
  assert.equal(stockOf(t.db, small), 13, "3 left after the order, plus 10");
  assert.equal(stockOf(t.db, big), 4);

  // The owner opens the form (13) and sets 50 g to 0. Meanwhile another order takes 2 (11).
  const again = await c.page(`/admin/products/${tea.id}`);
  await placeOrder(t.client(), small, 2);
  await c.post(
    `/admin/products/${tea.id}`,
    productForm(csrf, {
      name: "Assam",
      kind: "black",
      price_50: "4.00",
      stock_50: "0",
      price_100: "7.00",
      stock_100: "4",
      stock_shown_50: hiddenField(again, "stock_shown_50"),
      stock_shown_100: hiddenField(again, "stock_shown_100"),
    }),
  );
  assert.equal(stockOf(t.db, small), 0, "never below 0");
});

test("a form with errors keeps the stock it first showed", async () => {
  const t = makeTestApp();
  const cup = addProduct(t.db, { name: "Cup", priceCents: 1000, stock: 5 });
  const [variant] = cup.variantIds as [number];
  const { c, csrf } = await loggedIn(t);
  const bad = await c.post(
    `/admin/products/${cup.id}`,
    productForm(csrf, { name: "Cup", kind: "teaware", price_none: "abc", stock_none: "9", stock_shown_none: "5" }),
  );
  assert.equal(bad.status, 422);
  const page = await bad.text();
  assert.equal(hiddenField(page, "stock_none"), "9");
  assert.equal(hiddenField(page, "stock_shown_none"), "5", "still the stock from the first open, not the stock now");

  await placeOrder(t.client(), variant, 2);
  await c.post(
    `/admin/products/${cup.id}`,
    productForm(csrf, { name: "Cup", kind: "teaware", price_none: "10", stock_none: "9", stock_shown_none: hiddenField(page, "stock_shown_none") }),
  );
  assert.equal(stockOf(t.db, variant), 7, "3 left after the order, plus the owner's 4");
});
