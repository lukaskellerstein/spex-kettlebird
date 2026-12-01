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
  body: string;
}

let server: Server;
let port: number;

// Sends the path as it is, with no dot segment resolved, as a raw client may.
function send(method: string, path: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method, path }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, contentType: res.headers["content-type"], body }));
    });
    req.on("error", reject);
    req.end();
  });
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
  for (const path of ["/basket", "/products/sencha", "/search?q=sencha", "/photos/../package.json", "/photos/nope.svg"]) {
    const answer = await send("GET", path);
    assert.equal(answer.status, 404, path);
    assert.equal(answer.contentType, "text/plain; charset=utf-8", path);
  }
});

test("POST / answers 404", async () => {
  const answer = await send("POST", "/");
  assert.equal(answer.status, 404);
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
