// The basket on the web: the cookie, and the forms under /kosik.
//
// The middleware reads the cookie once per request and puts the cleaned
// basket on the context. Routes only change `c.get('basket')`. The
// middleware writes the cookie once, after the route, so an answer never
// has two `basket` cookie lines.

import type { DatabaseSync } from 'node:sqlite';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { addOne, cleanBasket, parseBasket, priceBasket, removeLine, serializeBasket, setAmount } from './basket.ts';
import type { BasketEntry, ProductsBySlug } from './basket.ts';
import { listProducts } from './catalog.ts';
import { basketPage } from './views/basket-page.ts';

export const BASKET_COOKIE = 'basket';

// 2 hours. EU rules let a store keep a basket cookie without consent only
// for a visit or a few hours. Every page starts the 2 hours again.
export const BASKET_MAX_AGE_SECONDS = 7200;

export type AppEnv = { Variables: { basket: BasketEntry[]; products: ProductsBySlug } };

// Only pages and form answers restart the 2 hours. Photos and the CSS file
// do not touch the cookie.
function isPage(res: Response): boolean {
  return res.status === 303 || (res.headers.get('content-type') ?? '').startsWith('text/html');
}

export function basketMiddleware(db: DatabaseSync): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const raw = getCookie(c, BASKET_COOKIE);
    const products: ProductsBySlug = new Map(listProducts(db).map((p) => [p.slug, p]));
    c.set('products', products);
    c.set('basket', cleanBasket(parseBasket(raw), products));

    await next();

    if (!isPage(c.res)) return;
    const basket = c.get('basket');
    if (basket.length > 0) {
      setCookie(c, BASKET_COOKIE, serializeBasket(basket), {
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
        maxAge: BASKET_MAX_AGE_SECONDS,
      });
    } else if (raw !== undefined) {
      deleteCookie(c, BASKET_COOKIE, { path: '/' });
    }
  };
}

// The form fields, or none when the body does not parse (for example a
// hand-made "multipart" body with no boundary). Such a form then changes
// nothing, like any other bad form, and the owners' terminal stays quiet.
async function formFields(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  try {
    return await c.req.parseBody();
  } catch {
    return {};
  }
}

export function registerBasketRoutes(app: Hono<AppEnv>): void {
  app.post('/kosik/pridat', async (c) => {
    const { slug } = await formFields(c);
    const product = typeof slug === 'string' ? c.get('products').get(slug) : undefined;
    if (!product) return c.redirect('/', 303);
    c.set('basket', addOne(c.get('basket'), product));
    // Only a slug from the database goes into the Location header.
    return c.redirect(`/#${product.slug}`, 303);
  });

  app.get('/kosik', (c) => c.html(basketPage(priceBasket(c.get('basket'), c.get('products')))));

  // A bad slug or a bad amount changes nothing. The answer is the same.
  app.post('/kosik/zmenit', async (c) => {
    const { slug, amount } = await formFields(c);
    const product = typeof slug === 'string' ? c.get('products').get(slug) : undefined;
    const value = parseAmount(amount);
    if (product && value !== null) c.set('basket', setAmount(c.get('basket'), product, value));
    return c.redirect('/kosik', 303);
  });

  app.post('/kosik/odebrat', async (c) => {
    const { slug } = await formFields(c);
    if (typeof slug === 'string') c.set('basket', removeLine(c.get('basket'), slug));
    return c.redirect('/kosik', 303);
  });
}

// The amount from the form: a whole number from 0 to 999, as digits only.
// Anything else ("3e2", "1.5", "+3", " 3", a file) gives null.
export function parseAmount(value: unknown): number | null {
  return typeof value === 'string' && /^[0-9]{1,3}$/.test(value) ? Number(value) : null;
}
