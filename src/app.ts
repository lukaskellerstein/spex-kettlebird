import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { adminCount, newSetupCode } from './admin/auth.ts';
import { adminRoutes } from './admin/routes.ts';
import type { Config } from './config.ts';
import { openDb } from './db.ts';
import { htmlReply, createRouter, HttpError, type Reply, type Route } from './http/router.ts';
import { OutboxMailer, type Mailer } from './mail/mailer.ts';
import { createPaymentProvider } from './payments/index.ts';
import type { PaymentProvider } from './payments/provider.ts';
import { expireUnpaidOrders, forgetOldUnpaidOrders, type Services } from './services.ts';
import { shopRoutes } from './shop/routes.ts';
import { errorPage } from './views/layout.ts';

const PUBLIC_DIR = path.join(import.meta.dirname, '..', 'public');
const STATIC_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function staticRoutes(): Route[] {
  const files = new Map<string, { type: string; body: Buffer }>();
  for (const name of fs.readdirSync(PUBLIC_DIR)) {
    const type = STATIC_TYPES[path.extname(name)];
    if (type) files.set(name, { type, body: fs.readFileSync(path.join(PUBLIC_DIR, name)) });
  }
  return [
    {
      method: 'GET',
      path: '/static/:file',
      handler: (ctx): Reply => {
        const file = files.get(ctx.params.file!);
        if (!file) throw new HttpError(404, 'Soubor nenalezen.');
        return { status: 200, headers: { 'Content-Type': file.type, 'Cache-Control': 'public, max-age=3600' }, body: file.body };
      },
    },
  ];
}

export type App = {
  services: Services;
  server: http.Server;
  /** Set while no owner account exists. Printed in the terminal at start. */
  setup: { code: string | null };
  listen(): Promise<void>;
  close(): Promise<void>;
};

export function createApp(config: Config, overrides: { payments?: PaymentProvider; mailer?: Mailer } = {}): App {
  const db = openDb(config.dbFile);
  const services: Services = {
    db,
    config,
    payments: overrides.payments ?? createPaymentProvider(db, config),
    mailer:
      overrides.mailer ?? new OutboxMailer({ dir: config.outboxDir, from: config.shopEmail, fromName: config.shopName }),
  };
  const setup = { code: adminCount(db) === 0 ? newSetupCode() : null };

  const routes: Route[] = [
    ...staticRoutes(),
    ...shopRoutes(services),
    ...adminRoutes(services, setup),
    ...(services.payments.routes ?? []),
  ];
  const handle = createRouter(routes, (status, message) =>
    htmlReply(errorPage(status, message, config.shopName), status),
  );
  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error('Response failed:', err);
      res.destroy();
    });
  });

  let timer: NodeJS.Timeout | null = null;

  return {
    services,
    server,
    setup,
    listen: () =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, () => {
          if (config.port === 0) {
            // Tests ask for any free port; links must point to the real one.
            config.baseUrl = `http://${config.host}:${(server.address() as AddressInfo).port}`;
          }
          timer = setInterval(() => {
            expireUnpaidOrders(services).catch((err) => console.error('Expiring unpaid orders failed:', err));
            try {
              forgetOldUnpaidOrders(services);
            } catch (err) {
              console.error('Clearing old unpaid orders failed:', err);
            }
          }, 60_000);
          timer.unref();
          resolve();
        });
      }),
    close: () =>
      new Promise((resolve) => {
        if (timer) clearInterval(timer);
        server.closeAllConnections();
        server.close(() => {
          db.close();
          resolve();
        });
      }),
  };
}
