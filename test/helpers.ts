import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { setAccount } from '../src/accounts.ts';
import type { BasketLine } from '../src/basket.ts';
import { FakePayment } from '../src/fake-payment.ts';
import type { Mailer } from '../src/mail.ts';
import { createPendingOrder, markPaid } from '../src/orders.ts';
import { OutboxMailer } from '../src/outbox-mailer.ts';
import { addProduct } from '../src/products.ts';
import { createApp } from '../src/server.ts';

/** A path to a data file that does not exist yet, in a new temp folder. */
export function freshDataFile(): string {
  return join(mkdtempSync(join(tmpdir(), 'kettlebird-')), 'data', 'kettlebird.sqlite');
}

/** A path to an outbox folder that does not exist yet, in a new temp folder. */
export function freshOutbox(): string {
  return join(mkdtempSync(join(tmpdir(), 'kettlebird-')), 'outbox');
}

/**
 * Serves the app on a free port of 127.0.0.1, with the offline fake payment provider and
 * a mailer that writes into a new temp outbox folder.
 */
export async function serve(
  db: DatabaseSync,
  { payment = new FakePayment(), outbox = freshOutbox(), mailer }: { payment?: FakePayment; outbox?: string; mailer?: Mailer } = {},
): Promise<{ url: string; payment: FakePayment; outbox: string; close: () => Promise<void> }> {
  const server = createApp(db, { payment, mailer: mailer ?? new OutboxMailer(outbox) });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    payment,
    outbox,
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

/** A browser with its own cookies. It follows no redirects, so a test sees each answer. */
export class Visitor {
  readonly jar = new Map<string, string>();
  readonly base: string;
  constructor(base: string) {
    this.base = base;
  }

  /** All cookies as one Cookie header, for example `a=1; b=2`. */
  get cookie(): string {
    return [...this.jar].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  set cookie(header: string) {
    this.jar.clear();
    for (const part of header.split(';')) {
      const at = part.indexOf('=');
      if (at > 0) this.jar.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
    }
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

  /** Posts a form as multipart/form-data, as a browser does for a form with a file. */
  postMultipart(path: string, form: FormData): Promise<Response> {
    return this.send(path, { method: 'POST', body: form });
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
      const [pair = '', ...attributes] = set.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      if (value === '' || attributes.some((a) => /^\s*max-age=0\s*$/i.test(a))) this.jar.delete(name);
      else this.jar.set(name, value);
    }
    return res;
  }
}

/** The CSRF token of the first form on a page. */
export function csrfOf(html: string): string {
  const token = html.match(/name="csrf" value="([^"]+)"/)?.[1];
  if (!token) throw new Error('no csrf token on the page');
  return token;
}

/** Signs a visitor in through the sign-in page, as a browser does. Returns the answer to the sign-in. */
export async function signIn(visitor: Visitor, email: string, password: string): Promise<Response> {
  const page = await visitor.page('/admin/sign-in');
  return visitor.post('/admin/sign-in', { csrf: csrfOf(page), email, password });
}

/** A new owner account, and a visitor who is signed in with it. */
export async function owner(db: DatabaseSync, base: string, email = 'jana@kettlebird.cz'): Promise<Visitor> {
  const password = 'Heslo-pro-testy-123';
  await setAccount(db, email, password);
  const visitor = new Visitor(base);
  const res = await signIn(visitor, email, password);
  if (res.status !== 303) throw new Error(`sign-in: ${res.status}`);
  return visitor;
}

/** A checkout form with no mistakes, and the tick that accepts the terms. */
export const goodAddress = {
  name: 'Jana Nováková',
  street: 'Dlouhá 12',
  city: 'Praha',
  postal_code: '110 00',
  email: 'jana@example.cz',
  terms: 'yes',
};

export type OrderInput = {
  name?: string;
  email?: string;
  /** When the order was paid. */
  at?: string;
  items?: { name: string; price: number; quantity: number }[];
  shipping?: number;
};

/**
 * Saves an order as checkout does, and leaves it pending. Each line gets its own product
 * in the store: a teapot or cup, so the line needs no size. Returns the order id.
 */
export function pendingOrder(db: DatabaseSync, o: OrderInput = {}): number {
  const items = o.items ?? [{ name: 'Sencha', price: 320, quantity: 2 }];
  const lines: BasketLine[] = items.map((i) => ({
    ...i,
    productId: addProduct(db, { name: i.name, kind: 'teaware', description: '', price: i.price, stock: 100 }),
    grams: null,
    stock: 100,
    lineTotal: i.price * i.quantity,
  }));
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const shipping = o.shipping ?? 99;
  const { id } = createPendingOrder(db, {
    basketId: 'b'.repeat(22),
    address: {
      name: o.name ?? goodAddress.name,
      street: goodAddress.street,
      city: goodAddress.city,
      postalCode: goodAddress.postal_code,
      email: o.email ?? goodAddress.email,
    },
    lines,
    totals: { subtotal, shipping, total: subtotal + shipping },
    provider: 'fake',
  });
  return id;
}

/** A paid order. Returns its number, for example "2026-0001". */
export function paidOrder(db: DatabaseSync, o: OrderInput = {}): string {
  const id = pendingOrder(db, o);
  const { number } = markPaid(db, id, new Date(o.at ?? '2026-03-05T13:04:00Z'));
  return number!;
}

/**
 * Starts `npm start` (src/main.ts) on a free port, with a clean environment:
 * no real keys reach the app.
 */
export async function startApp(
  dataFile: string,
  outbox = freshOutbox(),
): Promise<{ url: string; stop: () => void }> {
  const child = spawn(process.execPath, ['src/main.ts'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { PATH: process.env.PATH ?? '', KETTLEBIRD_DATA: dataFile, KETTLEBIRD_OUTBOX: outbox, PORT: '0' },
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

/** The .eml files in an outbox folder. A folder that does not exist has none. */
export function outboxMails(dir: string): { file: string; text: string }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .map((file) => ({ file, text: readFileSync(join(dir, file), 'utf8') }));
}

/** One header of a mail, with RFC 2047 words decoded. */
export function mailHeader(eml: string, name: string): string | undefined {
  const head = eml.split('\r\n\r\n')[0] ?? '';
  const line = head.split('\r\n').find((l) => l.toLowerCase().startsWith(`${name.toLowerCase()}:`));
  return line
    ?.slice(name.length + 1)
    .trim()
    .replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, b64: string) => Buffer.from(b64, 'base64').toString('utf8'));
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
