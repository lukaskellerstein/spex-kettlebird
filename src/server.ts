// Start the store: node --env-file-if-exists=.env src/server.ts
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { ConfigError, loadConfig } from "./config.ts";
import { openDb } from "./db.ts";
import { consoleLogger, errorInfo } from "./log.ts";
import { createApp, type App } from "./app.ts";
import { makePaymentProvider } from "./payments/index.ts";
import { logSender, smtpSender } from "./email/transport.ts";
import { startJobs } from "./jobs.ts";
import type { Deps } from "./context.ts";
import { missingLegal } from "./legal.ts";

const MAX_BODY_BYTES = 8 * 1024 * 1024;

function main(): void {
  const log = consoleLogger;
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      log.error(`Configuration problem: ${err.message}`);
      process.exit(1);
    }
    throw err;
  }
  const db = openDb(config.databasePath);
  const deps: Deps = {
    db,
    config,
    clock: () => new Date(),
    payments: makePaymentProvider(config),
    mail: config.mail.transport === "smtp" ? smtpSender(config.mail.url) : logSender(log),
    log,
  };
  const app = createApp(deps);
  const jobs = startJobs(deps);

  const server = createServer((req, res) => {
    serve(app, deps, req, res).catch((err) => {
      log.error("request failed", errorInfo(err));
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  server.requestTimeout = 30_000;
  server.listen(config.port, config.host, () => {
    log.info(`${config.shopName} runs on ${config.baseUrl} (listening on ${config.host}:${config.port})`);
    log.info(`Database: ${config.databasePath}. Payments: ${config.payment.provider}. Email: ${config.mail.transport}.`);
    const missing = missingLegal(db);
    if (missing.length > 0) log.warn(`Before you go live, fill in ${missing.join(", ")} (back office → Legal).`);
  });

  const stop = () => {
    log.info("Stopping...");
    jobs.stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

async function serve(app: App, deps: Deps, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody(req);
  if (body === "too-large") {
    res.writeHead(413, { "content-type": "text/plain" });
    res.end("The upload is too large.");
    return;
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const v of value) headers.append(name, v);
    else headers.set(name, value);
  }
  // Build the URL from our own base URL. Never trust the Host header for links.
  const url = new URL(req.url ?? "/", deps.config.baseUrl);
  const method = req.method ?? "GET";
  const request = new Request(url, {
    method,
    headers,
    body: method === "GET" || method === "HEAD" || body.length === 0 ? null : new Uint8Array(body),
  });
  const forwarded = deps.config.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim() : "";
  const ip = forwarded || req.socket.remoteAddress || "unknown";
  const response = await app.handle(request, { ip });

  const outHeaders: Record<string, string | string[]> = {};
  response.headers.forEach((value, name) => {
    if (name !== "set-cookie") outHeaders[name] = value;
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) outHeaders["set-cookie"] = cookies;
  res.writeHead(response.status, outHeaders);
  res.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
}

function readBody(req: IncomingMessage): Promise<Buffer | "too-large"> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > MAX_BODY_BYTES) {
      req.resume();
      resolve("too-large");
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      else if (!tooLarge) chunks.push(chunk);
    });
    req.on("end", () => resolve(tooLarge ? "too-large" : Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

main();
