import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp, type App } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';

export type TestApp = {
  app: App;
  config: Config;
  dir: string;
  client(): Client;
  /** All emails in the outbox, oldest first. */
  emails(): { file: string; text: string }[];
  close(): Promise<void>;
};

export async function startTestApp(): Promise<TestApp> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kettlebird-test-'));
  const config = loadConfig({ PORT: '0', DATA_DIR: path.join(dir, 'data'), OUTBOX_DIR: path.join(dir, 'outbox') }, dir);
  const app = createApp(config);
  await app.listen();
  return {
    app,
    config,
    dir,
    client: () => new Client(config.baseUrl),
    emails: () => {
      if (!fs.existsSync(config.outboxDir)) return [];
      return fs
        .readdirSync(config.outboxDir)
        .filter((f) => f.endsWith('.eml'))
        .sort()
        .map((file) => ({ file, text: fs.readFileSync(path.join(config.outboxDir, file), 'utf8') }));
    },
    close: async () => {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export type Res = { url: string; status: number; location: string | null; text: string; headers: Headers; bytes: Uint8Array };

/** A tiny browser: keeps cookies, does not follow redirects by itself. */
export class Client {
  readonly base: string;
  readonly cookies = new Map<string, string>();

  constructor(base: string) {
    this.base = base;
  }

  async request(method: string, url: string, body?: FormData | Record<string, string>, headers: Record<string, string> = {}): Promise<Res> {
    const target = url.startsWith('http') ? url : this.base + url;
    const h: Record<string, string> = { ...headers };
    if (this.cookies.size) h.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload: FormData | URLSearchParams | undefined;
    if (body instanceof FormData) payload = body;
    else if (body) payload = new URLSearchParams(body);
    const res = await fetch(target, { method, headers: h, body: payload, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const eq = pair!.indexOf('=');
      const name = pair!.slice(0, eq).trim();
      const value = pair!.slice(eq + 1).trim();
      if (attrs.some((a) => a.trim().toLowerCase() === 'max-age=0')) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return {
      url: target,
      status: res.status,
      location: res.headers.get('location'),
      text: new TextDecoder().decode(bytes),
      headers: res.headers,
      bytes,
    };
  }

  get(url: string): Promise<Res> {
    return this.request('GET', url);
  }

  post(url: string, body: FormData | Record<string, string>, headers?: Record<string, string>): Promise<Res> {
    return this.request('POST', url, body, headers);
  }

  /** Follows redirects like a browser, up to 5 steps. */
  async follow(res: Res): Promise<Res> {
    let current = res;
    for (let i = 0; i < 5 && current.location; i++) current = await this.get(current.location);
    return current;
  }
}

/** The value of a hidden _csrf field on a back office page. */
export function csrfFrom(page: string): string {
  const m = /name="_csrf" value="([^"]+)"/.exec(page);
  if (!m) throw new Error('No CSRF field on the page');
  return m[1]!;
}

/** The smallest valid PNG: 1×1 pixel. */
export const TINY_PNG: Uint8Array<ArrayBuffer> = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
);
