// The HTTP routes of the store (contracts/store-page.md, D6; contracts/basket-page.md): / is
// the store page, /basket the basket page, POST /basket/add adds a piece, POST /basket/set
// sets the amount of a line, POST /basket/remove takes a line out, /photos/ sends
// the photo files, and every other address or method answers 404.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { join } from "node:path";
import { addPiece, basketLines, basketPieces, basketSetCookie, knownEntries, readBasket, removeLine, setAmount } from "./basket.ts";
import type { BasketEntry } from "./basket.ts";
import { renderBasketPage } from "./basket-page.ts";
import type { Product } from "./catalog.ts";
import { renderStorePage } from "./page.ts";

export interface StoreServerOptions {
  // Reads the products for one request, from the data file.
  listProducts: () => Product[];
  // The folder of the photo files.
  photosDir: string;
}

const PHOTOS_PREFIX = "/photos/";
// A photo name is one plain file name: no slash, no dot path, nothing outside the folder.
const PHOTO_NAME = /^[a-z0-9-]+\.svg$/;
// A basket form body is at most this many bytes (D14).
const MAX_FORM_BYTES = 1024;
const DIGITS = /^[0-9]+$/;
const BAD_REQUEST_PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Bad request - Kettlebird</title></head>
<body><p>That request could not be read.</p><a href="/">Back to the store</a></body>
</html>
`;

function send(res: ServerResponse, status: number, contentType: string, body: string | Buffer): void {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body); // node sends no body for HEAD
}

function notFound(res: ServerResponse): void {
  send(res, 404, "text/plain; charset=utf-8", "Not found");
}

// The form body of a basket request (D14): over 1024 bytes, by Content-Length or as it
// arrives, is "too large".
function readForm(req: IncomingMessage): Promise<URLSearchParams | "too large"> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > MAX_FORM_BYTES) {
      req.resume();
      resolve("too large");
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_FORM_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(tooLarge ? "too large" : new URLSearchParams(Buffer.concat(chunks).toString("utf8"))));
    req.on("error", reject);
  });
}

function tooLarge(res: ServerResponse): void {
  res.writeHead(413, { "Content-Type": "text/plain; charset=utf-8", "Content-Length": 14, Connection: "close" });
  res.end("Body too large");
}

function badRequest(res: ServerResponse): void {
  send(res, 400, "text/html; charset=utf-8", BAD_REQUEST_PAGE);
}

// The product an id field names (D14): digits only, and a product of now.
function productOf(form: URLSearchParams, products: readonly Product[]): Product | undefined {
  const id = form.get("id");
  if (id === null || !DIGITS.test(id)) return undefined;
  return products.find((p) => p.id === Number(id));
}

// The change a basket form asks for: the new entries, or undefined for a 400 (D14).
type BasketChange = (form: URLSearchParams, products: readonly Product[], known: BasketEntry[]) => BasketEntry[] | undefined;

const addChange: BasketChange = (form, products, known) => {
  const product = productOf(form, products);
  return product === undefined ? undefined : addPiece(known, product);
};

const setChange: BasketChange = (form, products, known) => {
  const product = productOf(form, products);
  const amount = form.get("amount");
  if (product === undefined || amount === null || !DIGITS.test(amount)) return undefined;
  return setAmount(known, product, Number(amount));
};

const removeChange: BasketChange = (form, products, known) => {
  const product = productOf(form, products);
  return product === undefined ? undefined : removeLine(known, product.id);
};

const BASKET_CHANGES: Record<string, BasketChange> = {
  "/basket/add": addChange,
  "/basket/set": setChange,
  "/basket/remove": removeChange,
};

// A basket request (D14): 413 for a body too large, 400 for a bad field, else 303 to
// /basket with the cookie of the new basket.
async function changeBasket(
  req: IncomingMessage,
  res: ServerResponse,
  change: BasketChange,
  products: readonly Product[],
  entries: readonly BasketEntry[],
): Promise<void> {
  const form = await readForm(req);
  if (form === "too large") {
    tooLarge(res);
    return;
  }
  const next = change(form, products, knownEntries(entries, products));
  if (next === undefined) {
    badRequest(res);
    return;
  }
  res.writeHead(303, { Location: "/basket", "Set-Cookie": basketSetCookie(next), "Content-Length": 0 });
  res.end();
}

async function sendPhoto(res: ServerResponse, photosDir: string, name: string): Promise<void> {
  if (!PHOTO_NAME.test(name)) {
    notFound(res);
    return;
  }
  let bytes: Buffer;
  try {
    bytes = await readFile(join(photosDir, name));
  } catch {
    notFound(res); // no such file, or not a file
    return;
  }
  send(res, 200, "image/svg+xml", bytes);
}

async function route(req: IncomingMessage, res: ServerResponse, options: StoreServerOptions): Promise<void> {
  // The raw path, the query cut off; no dot segment is resolved.
  const path = (req.url ?? "").split("?")[0];
  if (req.method === "POST") {
    const change = Object.hasOwn(BASKET_CHANGES, path) ? BASKET_CHANGES[path] : undefined;
    if (change !== undefined) {
      await changeBasket(req, res, change, options.listProducts(), readBasket(req.headers.cookie));
      return;
    }
    notFound(res);
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    notFound(res);
    return;
  }
  if (path === "/") {
    const products = options.listProducts();
    const lines = basketLines(readBasket(req.headers.cookie), products);
    send(res, 200, "text/html; charset=utf-8", renderStorePage(products, basketPieces(lines)));
    return;
  }
  if (path === "/basket") {
    const products = options.listProducts();
    send(res, 200, "text/html; charset=utf-8", renderBasketPage(basketLines(readBasket(req.headers.cookie), products)));
    return;
  }
  if (path.startsWith(PHOTOS_PREFIX)) {
    await sendPhoto(res, options.photosDir, path.slice(PHOTOS_PREFIX.length));
    return;
  }
  notFound(res);
}

export function createStoreServer(options: StoreServerOptions): Server {
  return createServer((req, res) => {
    route(req, res, options).catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) send(res, 500, "text/plain; charset=utf-8", "Server error");
      else res.end();
    });
  });
}
