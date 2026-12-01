import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHandler, createShop } from '../src/app.ts';
import { setUser } from '../src/auth.ts';
import { categories, createProduct } from '../src/catalog.ts';
import { type Config, testConfig } from '../src/config.ts';
import { Db } from '../src/db.ts';
import { memoryTransport } from '../src/mail.ts';
import { fakeProvider, type PaymentProvider } from '../src/payments.ts';
import type { Shop } from '../src/shop.ts';

export function makeShop(overrides: Partial<Config> = {}, payments?: PaymentProvider) {
  const config = testConfig(overrides);
  const db = new Db(':memory:');
  const transport = memoryTransport();
  const fake = fakeProvider();
  const shop: Shop = createShop(config, db, { payments: payments ?? fake, transport });
  return { shop, db, transport, fake, config };
}

/** One tea with three sizes and one teapot. Returns their variant ids. */
export function addDemoProducts(shop: Shop) {
  const cats = categories(shop.db);
  const green = cats.find((c) => c.slug === 'green')!;
  const pots = cats.find((c) => c.slug === 'teapots')!;
  const teaId = createProduct(shop.db, {
    name: 'Sencha',
    categoryId: green.id,
    description: 'Grassy and bright.\n\nSecond paragraph.',
    hidden: false,
    variants: [
      { sizeGrams: 50, price: 650, stock: 10, stockBefore: null, active: true },
      { sizeGrams: 100, price: 1190, stock: 2, stockBefore: null, active: true },
      { sizeGrams: 250, price: 2690, stock: 0, stockBefore: null, active: true },
    ],
  });
  const potId = createProduct(shop.db, {
    name: 'Glass teapot',
    categoryId: pots.id,
    description: 'One litre.',
    hidden: false,
    variants: [{ sizeGrams: 0, price: 2900, stock: 3, stockBefore: null, active: true }],
  });
  const variant = (productId: number, size: number) =>
    shop.db.get<{ id: number }>('SELECT id FROM variants WHERE product_id = ? AND size_grams = ?', productId, size)!.id;
  return {
    teaId,
    potId,
    tea50: variant(teaId, 50),
    tea100: variant(teaId, 100),
    tea250: variant(teaId, 250),
    pot: variant(potId, 0),
  };
}

export function stockOf(shop: Shop, variantId: number): number {
  return shop.db.get<{ stock: number }>('SELECT stock FROM variants WHERE id = ?', variantId)!.stock;
}

export const CUSTOMER = {
  name: 'Jana Novak',
  email: 'jana@example.com',
  phone: '',
  address1: 'Main Street 1',
  address2: '',
  city: 'Galway',
  postcode: 'H91 X2Y3',
  note: '',
};

export async function addAdmin(shop: Shop, email = 'owner@kettlebird.test', password = 'correct horse battery') {
  await setUser(shop.db, email, password);
  return { email, password };
}

export interface Reply {
  status: number;
  location: string;
  text: string;
  headers: Headers;
}

/** A tiny browser: keeps cookies, does not follow redirects. */
export class Client {
  readonly base: string;
  readonly cookies = new Map<string, string>();

  constructor(base: string) {
    this.base = base;
  }

  async request(method: string, path: string, opts: { form?: Record<string, string>; body?: Buffer; headers?: Record<string, string> } = {}): Promise<Reply> {
    const headers: Record<string, string> = { ...opts.headers };
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    let body: string | Buffer | undefined;
    if (opts.form) {
      body = new URLSearchParams(opts.form).toString();
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (opts.body) {
      body = opts.body;
    }
    const res = await fetch(new URL(path, this.base), { method, headers, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const i = pair!.indexOf('=');
      const name = pair!.slice(0, i);
      const value = pair!.slice(i + 1);
      if (attrs.some((a) => a.trim() === 'Max-Age=0')) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return { status: res.status, location: res.headers.get('location') ?? '', text: await res.text(), headers: res.headers };
  }

  get(path: string) {
    return this.request('GET', path);
  }

  post(path: string, form: Record<string, string> = {}, headers: Record<string, string> = {}) {
    return this.request('POST', path, { form, headers });
  }

  async login(email: string, password: string): Promise<string> {
    const r = await this.post('/admin/login', { email, password });
    if (r.status !== 303) throw new Error(`login failed: ${r.status}`);
    return this.csrf();
  }

  /** Reads the CSRF token from a back office page. */
  async csrf(): Promise<string> {
    const page = await this.get('/admin/settings');
    const m = /name="_csrf" value="([^"]+)"/.exec(page.text);
    if (!m) throw new Error('no csrf token on the page');
    return m[1]!;
  }
}

export async function startServer(shop: Shop) {
  const server = http.createServer(createHandler(shop, { logRequests: false }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    client: () => new Client(base),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
