import { createHmac } from "node:crypto";
import { loadConfig } from "../src/config.ts";
import { openDb, type Db } from "../src/db.ts";
import { createProduct, getProduct, isSizedKind, type KindId, type VariantInput } from "../src/catalog.ts";
import { createApp } from "../src/app.ts";
import { silentLogger } from "../src/log.ts";
import { memorySender } from "../src/email/transport.ts";
import { FakeProvider } from "../src/payments/fake.ts";
import type { Deps } from "../src/context.ts";
import { createUser } from "../src/auth.ts";
import type { PaymentProvider } from "../src/payments/types.ts";
import { setShipping } from "../src/settings.ts";

export const BASE = "http://shop.test";

/**
 * Most tests use euro prices: €4.90 shipping, free from €50.
 * storeDefaults: true gives a new store as it starts without a .env (Kč, 99 Kč shipping, free from 1 000 Kč).
 */
export function makeTestApp(opts: { env?: Record<string, string>; payments?: PaymentProvider; storeDefaults?: boolean } = {}) {
  let now = new Date("2026-12-01T10:00:00Z");
  const testEnv = opts.storeDefaults ? {} : { CURRENCY: "EUR", LOCALE: "en-IE", SHOP_COUNTRY: "Ireland" };
  const config = loadConfig({ BASE_URL: BASE, ...testEnv, ...opts.env });
  const db = openDb(":memory:");
  if (!opts.storeDefaults) setShipping(db, { rateCents: 490, freeFromCents: 5000 });
  const mail = memorySender();
  const fake = new FakeProvider(config.baseUrl);
  const deps: Deps = {
    db,
    config,
    clock: () => now,
    payments: opts.payments ?? fake,
    mail,
    log: silentLogger,
  };
  const app = createApp(deps);
  return {
    app,
    deps,
    db,
    mail,
    fake,
    advanceMinutes(minutes: number) {
      now = new Date(now.getTime() + minutes * 60_000);
    },
    client() {
      return new Client(app);
    },
  };
}

/** Add a product. Returns its id and the ids of its variants (in size order). */
export function addProduct(
  db: Db,
  p: {
    name: string;
    kind?: KindId;
    description?: string;
    hidden?: boolean;
    priceCents?: number;
    stock?: number;
    variants?: VariantInput[];
  },
): { id: number; slug: string; variantIds: number[] } {
  const id = createProduct(
    db,
    {
      name: p.name,
      kind: p.kind ?? "teaware",
      description: p.description ?? `About ${p.name}.`,
      hidden: p.hidden ?? false,
      // Teas get one 100 g size unless the test says otherwise.
      variants: p.variants ?? [
        { sizeGrams: isSizedKind(p.kind ?? "teaware") ? 100 : null, priceCents: p.priceCents ?? 1000, stock: p.stock ?? 10 },
      ],
    },
    "2026-12-01T09:00:00.000Z",
  );
  const product = getProduct(db, id)!;
  return { id, slug: product.slug, variantIds: product.variants.map((v) => v.id) };
}

export function stockOf(db: Db, variantId: number): number {
  return (db.prepare("SELECT stock FROM variants WHERE id = ?").get(variantId) as { stock: number }).stock;
}

type Body = Record<string, string | number> | FormData;

/** A pretend browser: it keeps cookies between requests. */
export class Client {
  readonly cookies = new Map<string, string>();
  private readonly app: ReturnType<typeof createApp>;
  ip = "10.0.0.1";

  constructor(app: ReturnType<typeof createApp>) {
    this.app = app;
  }

  async request(method: string, path: string, body?: Body, headers: Record<string, string> = {}): Promise<Response> {
    const h = new Headers(headers);
    if (this.cookies.size > 0) {
      h.set("cookie", [...this.cookies].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; "));
    }
    let payload: BodyInit | undefined;
    if (body instanceof FormData) {
      payload = body;
    } else if (body) {
      payload = new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]));
    }
    const res = await this.app.handle(new Request(BASE + path, { method, headers: h, body: payload }), { ip: this.ip });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(";");
      const eq = pair!.indexOf("=");
      const name = pair!.slice(0, eq).trim();
      const value = decodeURIComponent(pair!.slice(eq + 1).trim());
      if (attrs.some((a) => a.trim().toLowerCase() === "max-age=0")) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }

  get(path: string): Promise<Response> {
    return this.request("GET", path);
  }

  post(path: string, body: Body = {}, headers: Record<string, string> = {}): Promise<Response> {
    return this.request("POST", path, body, headers);
  }

  /** GET a page and return its HTML. Fails the test on a non-200 status. */
  async page(path: string): Promise<string> {
    const res = await this.get(path);
    const text = await res.text();
    if (res.status !== 200) throw new Error(`GET ${path} returned ${res.status}: ${text.slice(0, 300)}`);
    return text;
  }
}

/** The value of a hidden form field in a page. */
export function hiddenField(htmlText: string, name: string): string {
  const m = new RegExp(`name="${name}" value="([^"]*)"`).exec(htmlText);
  if (!m) throw new Error(`No field ${name} in page`);
  return m[1]!;
}

export const ADMIN_PASSWORD = "correct horse battery";

/** A user who is logged in to the back office, and the CSRF token for forms. */
export async function loggedIn(t: ReturnType<typeof makeTestApp>): Promise<{ c: Client; csrf: string }> {
  await createUser(t.db, { email: "Mia@Kettlebird.test", name: "Mia", password: ADMIN_PASSWORD }, new Date());
  const c = t.client();
  const res = await c.post("/admin/login", { email: "mia@kettlebird.test", password: ADMIN_PASSWORD });
  if (res.status !== 303) throw new Error(`login failed: ${res.status}`);
  const page = await c.page("/admin");
  return { c, csrf: hiddenField(page, "_csrf") };
}

/** A Stripe-Signature header for this payload, made the way Stripe makes it. */
export function stripeSignature(payload: string, at: Date, secret: string): string {
  const t = Math.floor(at.getTime() / 1000);
  const sig = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  return `t=${t},v1=${sig}`;
}

/** Send a Stripe webhook event to the store, signed with the secret unless a signature is given. */
export function sendStripeEvent(
  t: ReturnType<typeof makeTestApp>,
  secret: string,
  type: string,
  object: Record<string, unknown>,
  signature?: string,
): Promise<Response> {
  const payload = JSON.stringify({ id: `evt_${Math.random()}`, type, data: { object } });
  return t.app.handle(
    new Request(`${BASE}/webhooks/stripe`, {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signature ?? stripeSignature(payload, t.deps.clock(), secret) },
      body: payload,
    }),
  );
}
