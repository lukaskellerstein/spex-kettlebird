// The HTTP routes of the store (contracts/store-page.md, D6): / is the store page, /photos/
// sends the photo files, and every other address answers 404.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { join } from "node:path";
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
  if (req.method !== "GET" && req.method !== "HEAD") {
    notFound(res);
    return;
  }
  // The raw path, the query cut off; no dot segment is resolved.
  const path = (req.url ?? "").split("?")[0];
  if (path === "/") {
    send(res, 200, "text/html; charset=utf-8", renderStorePage(options.listProducts()));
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
