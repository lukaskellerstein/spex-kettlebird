import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";

export type App = {
  db: DatabaseSync;
};

type Handler = (app: App, req: IncomingMessage, res: ServerResponse) => void;

const routes: Record<string, Handler> = {
  "GET /health": (_app, _req, res) => {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("ok");
  },
};

export function createApp(app: App): Server {
  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    handler(app, req, res);
  });
}
