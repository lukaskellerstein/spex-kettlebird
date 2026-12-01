import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { SEED } from "./catalog.ts";
import type { Product } from "./catalog.ts";
import { createStoreServer } from "./server.ts";
import { readSettings, STORE_DIR } from "./settings.ts";

const PRODUCTS: Product[] = SEED.map((product, index) => ({ id: index + 1, ...product }));

interface Answer {
  status: number;
  contentType: string | undefined;
  location: string | undefined;
  setCookie: string[];
  body: string;
}

let server: Server;
let port: number;

// Sends the path as it is, with no dot segment resolved, as a raw client may.
function send(method: string, path: string, options: { cookie?: string; form?: string } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string | number> = {};
    if (options.cookie !== undefined) headers.cookie = options.cookie;
    if (options.form !== undefined) {
      headers["content-type"] = "application/x-www-form-urlencoded";
      headers["content-length"] = Buffer.byteLength(options.form);
    }
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          contentType: res.headers["content-type"],
          location: res.headers.location,
          setCookie: res.headers["set-cookie"] ?? [],
          body,
        }),
      );
    });
    req.on("error", reject);
    req.end(options.form);
  });
}

function cookieParts(line: string): string[] {
  return line.split(";").map((part) => part.trim());
}

before(async () => {
  server = createStoreServer({ listProducts: () => PRODUCTS, photosDir: join(STORE_DIR, "public", "photos") });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("GET / answers 200 with text/html; charset=utf-8 and the store page", async () => {
  const answer = await send("GET", "/");
  assert.equal(answer.status, 200);
  assert.equal(answer.contentType, "text/html; charset=utf-8");
  assert.match(answer.body, /<h1>Kettlebird<\/h1>/);
  for (const product of SEED) assert.ok(answer.body.includes(`data-product="${product.name}"`), product.name);
});

test("each of the 10 photo src values of the page answers 200 with image/svg+xml", async () => {
  const page = await send("GET", "/");
  const sources = [...page.body.matchAll(/<img src="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(sources.length, 10);
  assert.equal(new Set(sources).size, 10);
  for (const src of sources) {
    const answer = await send("GET", src);
    assert.equal(answer.status, 200, src);
    assert.equal(answer.contentType, "image/svg+xml", src);
    assert.ok(answer.body.length >= 1, src);
  }
});

test("addresses the store does not have answer 404", async () => {
  for (const path of ["/basket/clear", "/basket/add", "/products/sencha", "/search?q=sencha", "/photos/../package.json", "/photos/nope.svg"]) {
    const answer = await send("GET", path);
    assert.equal(answer.status, 404, path);
    assert.equal(answer.contentType, "text/plain; charset=utf-8", path);
  }
});

test("POST / answers 404", async () => {
  const answer = await send("POST", "/");
  assert.equal(answer.status, 404);
});

test("POST /basket/clear answers 404", async () => {
  const answer = await send("POST", "/basket/clear", { form: "id=1" });
  assert.equal(answer.status, 404);
});

test("add Sencha with no cookie answers 303 to /basket with basket=1:1 for 7200 s", async () => {
  const answer = await send("POST", "/basket/add", { form: "id=1" });
  assert.equal(answer.status, 303);
  assert.equal(answer.location, "/basket");
  assert.equal(answer.setCookie.length, 1);
  const parts = cookieParts(answer.setCookie[0]);
  assert.equal(parts[0], "basket=1:1");
  for (const attribute of ["Max-Age=7200", "Path=/", "HttpOnly", "SameSite=Lax"]) {
    assert.ok(parts.includes(attribute), attribute);
  }
});

test("add Da Hong Pao (id 6, stock 0) to basket=1:1 keeps basket=1:1", async () => {
  const answer = await send("POST", "/basket/add", { form: "id=6", cookie: "basket=1:1" });
  assert.equal(answer.status, 303);
  assert.equal(answer.location, "/basket");
  assert.equal(answer.setCookie.length, 1);
  assert.equal(cookieParts(answer.setCookie[0])[0], "basket=1:1");
});

test("add of id 999 answers 400 with a link to / and no Set-Cookie", async () => {
  for (const form of ["id=999", "id=abc", "id=", ""]) {
    const answer = await send("POST", "/basket/add", { form, cookie: "basket=1:1" });
    assert.equal(answer.status, 400, form);
    assert.equal(answer.contentType, "text/html; charset=utf-8", form);
    assert.ok(answer.body.includes('href="/"'), form);
    assert.deepEqual(answer.setCookie, [], form);
  }
});

test("an add with a 1025-byte body answers 413 with no Set-Cookie", async () => {
  const head = "id=1&pad=";
  const form = head + "x".repeat(1025 - head.length);
  assert.equal(Buffer.byteLength(form), 1025);
  const answer = await send("POST", "/basket/add", { form, cookie: "basket=1:1" });
  assert.equal(answer.status, 413);
  assert.deepEqual(answer.setCookie, []);
});

function cookieValue(answer: Answer): string {
  assert.equal(answer.setCookie.length, 1);
  return cookieParts(answer.setCookie[0])[0];
}

test("set Sencha to 11 on basket=1:2 answers 303 with basket=1:10, held to the stock", async () => {
  const answer = await send("POST", "/basket/set", { form: "id=1&amount=11", cookie: "basket=1:2" });
  assert.equal(answer.status, 303);
  assert.equal(answer.location, "/basket");
  assert.equal(cookieValue(answer), "basket=1:10");
});

test("set Sencha to 5 on basket=1:2 gives basket=1:5", async () => {
  const answer = await send("POST", "/basket/set", { form: "id=1&amount=5", cookie: "basket=1:2" });
  assert.equal(answer.status, 303);
  assert.equal(cookieValue(answer), "basket=1:5");
});

test("set Sencha to 0 on basket=1:2.9:1 gives basket=9:1", async () => {
  const answer = await send("POST", "/basket/set", { form: "id=1&amount=0", cookie: "basket=1:2.9:1" });
  assert.equal(answer.status, 303);
  assert.equal(cookieValue(answer), "basket=9:1");
});

test("remove 9 on basket=1:2.9:1 gives basket=1:2", async () => {
  const answer = await send("POST", "/basket/remove", { form: "id=9", cookie: "basket=1:2.9:1" });
  assert.equal(answer.status, 303);
  assert.equal(answer.location, "/basket");
  assert.equal(cookieValue(answer), "basket=1:2");
});

test("remove 1 on basket=1:1 clears the cookie with Max-Age=0 and Path=/", async () => {
  const answer = await send("POST", "/basket/remove", { form: "id=1", cookie: "basket=1:1" });
  assert.equal(answer.status, 303);
  assert.equal(answer.setCookie.length, 1);
  const parts = cookieParts(answer.setCookie[0]);
  assert.equal(parts[0], "basket=");
  assert.ok(parts.includes("Max-Age=0"));
  assert.ok(parts.includes("Path=/"));
});

test("set with amount -1, abc or none answers 400 with no Set-Cookie", async () => {
  for (const form of ["id=1&amount=-1", "id=1&amount=abc", "id=1&amount=", "id=1", "id=999&amount=1"]) {
    const answer = await send("POST", "/basket/set", { form, cookie: "basket=1:1" });
    assert.equal(answer.status, 400, form);
    assert.ok(answer.body.includes('href="/"'), form);
    assert.deepEqual(answer.setCookie, [], form);
  }
});

test("remove of id 999 or abc answers 400 with no Set-Cookie", async () => {
  for (const form of ["id=999", "id=abc", ""]) {
    const answer = await send("POST", "/basket/remove", { form, cookie: "basket=1:1" });
    assert.equal(answer.status, 400, form);
    assert.deepEqual(answer.setCookie, [], form);
  }
});

test("remove of a product not in the basket answers 303 with the basket as it was", async () => {
  const answer = await send("POST", "/basket/remove", { form: "id=2", cookie: "basket=1:1" });
  assert.equal(answer.status, 303);
  assert.equal(cookieValue(answer), "basket=1:1");
});

test("add, set 3 and remove of id 1 each answer 303 to /basket", async () => {
  for (const [path, form] of [["/basket/add", "id=1"], ["/basket/set", "id=1&amount=3"], ["/basket/remove", "id=1"]]) {
    const answer = await send("POST", path, { form });
    assert.equal(answer.status, 303, path);
    assert.equal(answer.location, "/basket", path);
  }
});

test("GET of /basket/set and /basket/remove answers 404", async () => {
  for (const path of ["/basket/set", "/basket/remove"]) {
    const answer = await send("GET", path);
    assert.equal(answer.status, 404, path);
    assert.equal(answer.contentType, "text/plain; charset=utf-8", path);
  }
});

test("setting each of the 9 products in stock to 10 keeps the Set-Cookie line under 4096 bytes", async () => {
  let cookie: string | undefined;
  let last = "";
  for (const product of PRODUCTS.filter((p) => p.stock > 0)) {
    const answer = await send("POST", "/basket/set", { form: `id=${product.id}&amount=10`, cookie });
    assert.equal(answer.status, 303, product.name);
    last = answer.setCookie[0];
    cookie = cookieParts(last)[0];
  }
  assert.equal(cookie?.split("=")[1].split(".").length, 9);
  assert.ok(Buffer.byteLength(`Set-Cookie: ${last}`) < 4096);
});

test("GET /basket with basket=1:2.9:1 answers 200 with data-total 1668 CZK and no cookie", async () => {
  const answer = await send("GET", "/basket", { cookie: "basket=1:2.9:1" });
  assert.equal(answer.status, 200);
  assert.equal(answer.contentType, "text/html; charset=utf-8");
  assert.ok(answer.body.includes("<p data-total>1668 CZK</p>"));
  assert.deepEqual(answer.setCookie, []);
});

test("GET /basket with no cookie shows the empty basket", async () => {
  const answer = await send("GET", "/basket");
  assert.equal(answer.status, 200);
  assert.ok(answer.body.includes("Your basket is empty"));
  assert.deepEqual(answer.setCookie, []);
});

test("GET / reads Basket (0) for basket=hello and Basket (1) for basket=1:1.999:1, and sets no cookie", async () => {
  const broken = await send("GET", "/", { cookie: "basket=hello" });
  assert.equal(broken.status, 200);
  assert.match(broken.body, /<a href="\/basket"[^>]*>Basket \(0\)<\/a>/);
  assert.deepEqual(broken.setCookie, []);
  const unknown = await send("GET", "/", { cookie: "basket=1:1.999:1" });
  assert.match(unknown.body, /<a href="\/basket"[^>]*>Basket \(1\)<\/a>/);
  assert.deepEqual(unknown.setCookie, []);
});

test("readSettings of {} gives port 3000, data/kettlebird.db under STORE_DIR and public/photos", () => {
  const settings = readSettings({});
  assert.equal(settings.port, 3000);
  assert.equal(settings.dataFile, join(STORE_DIR, "data", "kettlebird.db"));
  assert.equal(settings.photosDir, join(STORE_DIR, "public", "photos"));
  assert.deepEqual(readSettings({ PORT: "", DATA_FILE: "" }), settings);
});

test("readSettings resolves a relative DATA_FILE from STORE_DIR and keeps an absolute one", () => {
  assert.equal(readSettings({ DATA_FILE: "tmp/other.db" }).dataFile, join(STORE_DIR, "tmp", "other.db"));
  assert.equal(readSettings({ DATA_FILE: "/var/store/k.db" }).dataFile, "/var/store/k.db");
  assert.equal(readSettings({ PORT: "3107" }).port, 3107);
});

test("readSettings throws an Error that names PORT for a bad PORT", () => {
  for (const value of ["abc", "0", "65536", "-1", "3000.5", " 3000"]) {
    assert.throws(() => readSettings({ PORT: value }), /PORT/, value);
  }
});
