import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { insertProduct } from "../src/products.ts";
import { validateCheckout } from "../src/checkout.ts";

const good = {
  name: "Jana Nováková",
  street: "Dlouhá 12",
  city: "Praha",
  postcode: "110 00",
  country: "Czechia",
  email: "jana@example.com",
};

test("a complete Czech form has no errors", () => {
  assert.deepEqual(validateCheckout(good), {});
  assert.deepEqual(validateCheckout({ ...good, country: "Česká republika", postcode: "11000" }), {});
});

test("each empty field is refused", () => {
  for (const field of Object.keys(good) as (keyof typeof good)[]) {
    const errors = validateCheckout({ ...good, [field]: "" });
    assert.ok(errors[field], `${field} empty should be refused`);
  }
});

test("an invalid email is refused", () => {
  for (const email of ["jana", "jana@", "@example.com", "jana@example", "jana @example.com", "a@b..c"]) {
    assert.ok(validateCheckout({ ...good, email }).email, email);
  }
});

test("an address outside Czechia is refused", () => {
  for (const country of ["Germany", "Slovakia", "USA"]) {
    assert.ok(validateCheckout({ ...good, country }).country, country);
  }
});

async function withBasket(fn: (url: string, cookie: string) => Promise<void>) {
  const db = openDb(":memory:");
  const server = createApp({ db });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const id = insertProduct(db, {
      kind: "green",
      photo: "x.svg",
      text: "t",
      priceHellers: 10000,
      slug: "a",
      name: "Tea A",
      stock: 10,
    });
    const add = await fetch(`${url}/basket/add`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `product=${id}&quantity=1`,
    });
    await fn(url, add.headers.get("set-cookie")!.split(";")[0]!);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function submit(url: string, cookie: string, data: Record<string, string>) {
  return fetch(`${url}/checkout`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie },
    body: new URLSearchParams(data).toString(),
  });
}

test("the checkout page has a form for name, address and email", async () => {
  await withBasket(async (url, cookie) => {
    const html = await (await fetch(`${url}/checkout`, { headers: { cookie } })).text();
    for (const f of ["name", "street", "city", "postcode", "country", "email"]) {
      assert.ok(html.includes(`name="${f}"`), f);
    }
  });
});

test("empty fields are refused with a message and the typed values stay", async () => {
  await withBasket(async (url, cookie) => {
    const r = await submit(url, cookie, { ...good, name: "", city: "" });
    assert.equal(r.status, 422);
    const html = await r.text();
    assert.ok(html.includes("Please enter your name."));
    assert.ok(html.includes("Please enter your city."));
    assert.ok(html.includes("Dlouhá 12"));
  });
});

test("an invalid email is refused with a message", async () => {
  await withBasket(async (url, cookie) => {
    const r = await submit(url, cookie, { ...good, email: "not-an-email" });
    assert.equal(r.status, 422);
    assert.ok((await r.text()).includes("valid email"));
  });
});

test("an address outside Czechia is refused with a message", async () => {
  await withBasket(async (url, cookie) => {
    const r = await submit(url, cookie, { ...good, country: "Germany" });
    assert.equal(r.status, 422);
    assert.ok((await r.text()).includes("We ship only inside Czechia."));
  });
});

test("a valid form is accepted and goes on to the order", async () => {
  await withBasket(async (url, cookie) => {
    const r = await submit(url, cookie, good);
    assert.equal(r.status, 303);
    assert.match(r.headers.get("location")!, /^\/order\/\d+\/done$/);
  });
});

test("form values are escaped in the page", async () => {
  await withBasket(async (url, cookie) => {
    const html = await (await submit(url, cookie, { ...good, name: '"><script>x</script>', email: "bad" })).text();
    assert.ok(!html.includes("<script>x"));
  });
});
