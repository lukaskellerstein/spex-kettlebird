import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { esc, formatCzk, page, stockLabel } from "./html.ts";
import { KIND_LABELS, getProductBySlug, listVisibleByKind } from "./products.ts";

export type App = {
  db: DatabaseSync;
};

type Ctx = {
  app: App;
  req: IncomingMessage;
  res: ServerResponse;
  params: string[];
};

type Handler = (ctx: Ctx) => void | Promise<void>;

const PHOTO_DIR = join(import.meta.dirname, "..", "public", "photos");
const PHOTO_TYPES: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
}

export function notFound(res: ServerResponse): void {
  sendHtml(res, 404, page("Not found", "<h1>Not found</h1><p><a href=\"/\">Back to the shop</a></p>"));
}

const health: Handler = ({ res }) => {
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end("ok");
};

const catalog: Handler = ({ app, res }) => {
  const groups = listVisibleByKind(app.db)
    .map(
      (g) => `<section>
<h2>${esc(KIND_LABELS[g.kind])}</h2>
<ul class="grid">
${g.products
  .map(
    (p) => `<li><a href="/products/${encodeURIComponent(p.slug)}">
<img src="/photos/${encodeURIComponent(p.photo)}" alt="${esc(p.name)}" width="200">
<div>${esc(p.name)}</div></a>
<div class="price">${formatCzk(p.priceHellers)}</div>
<div>${stockLabel(p.stock)}</div></li>`,
  )
  .join("\n")}
</ul>
</section>`,
    )
    .join("\n");
  sendHtml(res, 200, page("Tea, teapots and cups", `<h1>Our tea</h1>\n${groups}`));
};

const productPage: Handler = ({ app, res, params }) => {
  const product = getProductBySlug(app.db, params[0]!);
  if (!product || product.hidden) return notFound(res);
  const body = `<article>
<h1>${esc(product.name)}</h1>
<img src="/photos/${encodeURIComponent(product.photo)}" alt="${esc(product.name)}" width="400">
<p>${esc(product.text)}</p>
<p class="price">${formatCzk(product.priceHellers)}</p>
<p>${stockLabel(product.stock)}</p>
</article>`;
  sendHtml(res, 200, page(product.name, body));
};

const photo: Handler = async ({ res, params }) => {
  const name = params[0]!;
  const type = PHOTO_TYPES[extname(name).toLowerCase()];
  if (!type || !/^[\w.-]+$/.test(name) || name.startsWith(".")) return notFound(res);
  try {
    const data = await readFile(join(PHOTO_DIR, name));
    res.writeHead(200, { "content-type": type, "cache-control": "public, max-age=300" });
    res.end(data);
  } catch {
    notFound(res);
  }
};

const routes: { method: string; pattern: RegExp; handler: Handler }[] = [
  { method: "GET", pattern: /^\/$/, handler: catalog },
  { method: "GET", pattern: /^\/health$/, handler: health },
  { method: "GET", pattern: /^\/products\/([^/]+)$/, handler: productPage },
  { method: "GET", pattern: /^\/photos\/([^/]+)$/, handler: photo },
];

export function createApp(app: App): Server {
  return createServer(async (req, res) => {
    try {
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.pattern.exec(path);
        if (!m) continue;
        const params = m.slice(1).map((p) => decodeURIComponent(p));
        await r.handler({ app, req, res, params });
        return;
      }
      notFound(res);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      }
      res.end("Something went wrong");
    }
  });
}
