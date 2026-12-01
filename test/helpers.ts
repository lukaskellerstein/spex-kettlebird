import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { FakePayment } from '../src/fake-payment.ts';
import { createApp } from '../src/server.ts';

/** A path to a data file that does not exist yet, in a new temp folder. */
export function freshDataFile(): string {
  return join(mkdtempSync(join(tmpdir(), 'kettlebird-')), 'data', 'kettlebird.sqlite');
}

/** Serves the app on a free port of 127.0.0.1, with the offline fake payment provider. */
export async function serve(
  db: DatabaseSync,
  payment = new FakePayment(),
): Promise<{ url: string; payment: FakePayment; close: () => Promise<void> }> {
  const server = createApp(db, { payment });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    payment,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/** The HTML of each product card on the store page, by product name. */
export function cards(html: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [card] of html.matchAll(/<article class="product"[\s\S]*?<\/article>/g)) {
    const name = card.match(/<h3>([\s\S]*?)<\/h3>/)?.[1];
    if (name) found.set(name, card);
  }
  return found;
}

/** A browser with its own cookie. It follows no redirects, so a test sees each answer. */
export class Visitor {
  cookie = '';
  readonly base: string;
  constructor(base: string) {
    this.base = base;
  }

  get(path: string): Promise<Response> {
    return this.send(path, { method: 'GET' });
  }

  post(path: string, form: Record<string, string>): Promise<Response> {
    return this.send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
  }

  async page(path: string): Promise<string> {
    const res = await this.get(path);
    if (res.status !== 200) throw new Error(`GET ${path}: ${res.status}`);
    return res.text();
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.cookie) headers.set('Cookie', this.cookie);
    const res = await fetch(`${this.base}${path}`, { ...init, headers, redirect: 'manual' });
    for (const set of res.headers.getSetCookie()) {
      this.cookie = set.split(';')[0] ?? '';
    }
    return res;
  }
}

/** A checkout form with no mistakes. */
export const goodAddress = {
  name: 'Jana Nováková',
  street: 'Dlouhá 12',
  city: 'Praha',
  postal_code: '110 00',
  email: 'jana@example.cz',
};

/**
 * Starts `npm start` (src/main.ts) on a free port, with a clean environment:
 * no real keys reach the app.
 */
export async function startApp(dataFile: string): Promise<{ url: string; stop: () => void }> {
  const child = spawn(process.execPath, ['src/main.ts'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { PATH: process.env.PATH ?? '', KETTLEBIRD_DATA: dataFile, PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const url = await new Promise<string>((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      const found = out.match(/http:\/\/\S+/);
      if (found) resolve(found[0].replace(/\/$/, ''));
    });
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    child.on('exit', (code) => reject(new Error(`app stopped with code ${code}`)));
  });
  return { url, stop: () => child.kill() };
}

/** Each line of the basket page: product name and amount. */
export function basketLines(html: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const [row] of html.matchAll(/<tr class="line"[\s\S]*?<\/tr>/g)) {
    const name = row.match(/<td class="name">([\s\S]*?)<\/td>/)?.[1];
    const amount = row.match(/name="quantity" value="(\d+)"/)?.[1];
    if (name && amount) found.set(name, Number(amount));
  }
  return found;
}
