import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { getSetting, setSetting } from './db.js';
import * as catalog from './catalog.js';
import * as orders from './orders.js';
import * as auth from './auth.js';
import * as mailer from './mailer.js';
import * as v from './views.js';

const FORM_LIMIT = 1_000_000;
const UPLOAD_LIMIT = 6_000_000;
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const parseCookies = (h) => Object.fromEntries(String(h ?? '').split(';').map(s => s.trim()).filter(Boolean)
  .map(s => { const i = s.indexOf('='); return [s.slice(0, i), decodeURIComponent(s.slice(i + 1))]; }));

const parseMoney = (s) => {
  const n = Number(String(s ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) throw new Error('price must be a number, zero or more');
  return Math.round(n * 100);
};
const parseStock = (s) => {
  const n = Number(String(s ?? '0').trim() || 0);
  if (!Number.isInteger(n) || n < 0) throw new Error('stock must be a whole number, zero or more');
  return n;
};

function parseBasket(cookie) {
  return String(cookie ?? '').split(',').map(p => p.split(':').map(Number))
    .filter(([id, qty]) => Number.isInteger(id) && Number.isInteger(qty) && qty > 0)
    .map(([variantId, qty]) => ({ variantId, qty }));
}
const serializeBasket = (b) => b.map(i => `${i.variantId}:${i.qty}`).join(',');

export function createApp({ db, provider, send, config }) {
  const users = auth.parseUsers(config.users);
  const limiter = auth.makeLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
  const currency = config.currency;
  const secure = () => config.baseUrl.startsWith('https');

  async function notify(message) {
    try { await send(message); } catch (e) { console.error('email failed:', e.message); }
  }

  async function fulfillPaid(token, ref) {
    if (!orders.markPaid(db, token, ref)) return false;
    await notify(mailer.confirmationEmail(orders.getByToken(db, token), { shopName: config.shopName, currency }));
    return true;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const path = url.pathname;
    const method = req.method;
    const cookies = parseCookies(req.headers.cookie);
    const out = { cookies: [] };

    const setCookie = (name, value, { maxAge, strict = false, httpOnly = true } = {}) =>
      out.cookies.push(`${name}=${encodeURIComponent(value)}; Path=/; ${httpOnly ? 'HttpOnly; ' : ''}SameSite=${strict ? 'Strict' : 'Lax'}${secure() ? '; Secure' : ''}${maxAge !== undefined ? `; Max-Age=${maxAge}` : ''}`);
    const send_ = (status, body, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'same-origin', 'Set-Cookie': out.cookies, ...headers });
      res.end(body);
    };
    const redirect = (to) => send_(303, '', { Location: to });
    const form = async () => Object.fromEntries(new URLSearchParams((await readBody(req, FORM_LIMIT)).toString()));

    const basket = parseBasket(cookies.basket);
    const page = (title, body, opts = {}) => v.layout({ title, body, shopName: config.shopName, basketCount: basket.reduce((s, i) => s + i.qty, 0), ...opts });
    const user = auth.readSession(cookies.session, config.sessionKey);

    // ---------- public shop ----------
    if (method === 'GET' && (path === '/' || path.startsWith('/c/'))) {
      const cat = path === '/' ? null : path.slice(3);
      if (cat && !catalog.CATEGORIES.includes(cat)) throw new HttpError(404, 'Not found');
      const groups = (cat ? [cat] : catalog.CATEGORIES).map(c => ({ category: c, products: catalog.listVisible(db, c) }));
      return send_(200, page(cat ? v.CATEGORY_NAMES[cat] : 'Home', v.homePage({ groups, currency, category: cat })));
    }
    let m;
    if (method === 'GET' && (m = path.match(/^\/p\/(\d+)$/))) {
      const p = catalog.getVisible(db, Number(m[1]));
      if (!p) throw new HttpError(404, 'Not found');
      return send_(200, page(p.name, v.productPage(p, currency)));
    }
    if (method === 'GET' && path.startsWith('/uploads/')) {
      const name = path.slice(9);
      if (!config.uploadDir || !/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(name) || !existsSync(join(config.uploadDir, name))) throw new HttpError(404, 'Not found');
      res.writeHead(200, { 'Content-Type': MIME[name.split('.')[1]], 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      return createReadStream(join(config.uploadDir, name)).pipe(res);
    }

    if (method === 'POST' && path === '/basket/add') {
      const f = await form();
      const next = [...basket];
      const variantId = Number(f.variantId), qty = Math.min(20, Math.max(1, parseInt(f.qty, 10) || 1));
      const hit = next.find(i => i.variantId === variantId);
      if (hit) hit.qty = Math.min(20, hit.qty + qty); else next.push({ variantId, qty });
      try { orders.priceBasket(db, next); } catch (e) { return send_(400, page('Basket', v.basketPage({ priced: null, error: e.message, currency, country: config.country }))); }
      setCookie('basket', serializeBasket(next), { maxAge: 7 * 86400, httpOnly: false });
      return redirect('/basket');
    }
    if (method === 'POST' && path === '/basket/update') {
      const f = await form();
      const next = basket.filter(i => i.variantId !== Number(f.variantId));
      const qty = Math.min(20, parseInt(f.qty, 10) || 0);
      if (qty > 0) next.push({ variantId: Number(f.variantId), qty });
      setCookie('basket', serializeBasket(next), { maxAge: 7 * 86400, httpOnly: false });
      return redirect('/basket');
    }
    const tryPrice = () => { try { return { priced: orders.priceBasket(db, basket) }; } catch (e) { return { error: e.message }; } };
    if (method === 'GET' && path === '/basket') {
      const r = basket.length ? tryPrice() : {};
      return send_(200, page('Basket', v.basketPage({ priced: r.priced, error: r.error, currency, country: config.country })));
    }
    if (method === 'GET' && path === '/checkout') {
      const r = tryPrice();
      if (!r.priced) return send_(200, page('Basket', v.basketPage({ priced: null, error: r.error, currency, country: config.country })));
      return send_(200, page('Checkout', v.checkoutPage({ priced: r.priced, currency, country: config.country })));
    }
    if (method === 'POST' && path === '/checkout') {
      const f = await form();
      orders.expirePending(db);
      let order;
      try { order = orders.createOrder(db, basket, f); } catch (e) {
        const r = tryPrice();
        if (!r.priced) return send_(400, page('Basket', v.basketPage({ priced: null, error: e.message, currency, country: config.country })));
        return send_(400, page('Checkout', v.checkoutPage({ priced: r.priced, currency, error: e.message, values: f, country: config.country })));
      }
      try {
        const { url: payUrl } = await provider.createCheckout(order, {
          baseUrl: config.baseUrl,
          successUrl: `${config.baseUrl}/thanks/${order.token}`,
          cancelUrl: `${config.baseUrl}/cancelled/${order.token}`,
        });
        return redirect(payUrl);
      } catch (e) {
        orders.cancelPending(db, order.token);
        console.error('checkout failed:', e.message);
        const r = tryPrice();
        return send_(502, page('Checkout', v.checkoutPage({ priced: r.priced, currency, values: f, country: config.country,
          error: 'We could not reach the payment service. Nothing was charged. Please try again in a moment.' })));
      }
    }
    if (method === 'GET' && (m = path.match(/^\/thanks\/([0-9a-f]{32})$/))) {
      const o = orders.getByToken(db, m[1]);
      if (!o) throw new HttpError(404, 'Not found');
      if (o.status !== 'pending' && o.status !== 'cancelled') setCookie('basket', '', { maxAge: 0, httpOnly: false });
      return send_(200, page('Thank you', v.thanksPage(o, currency)));
    }
    if (method === 'GET' && (m = path.match(/^\/cancelled\/([0-9a-f]{32})$/))) {
      orders.cancelPending(db, m[1]);
      return redirect('/basket');
    }
    if (path.startsWith('/pay/fake/')) {
      const o = provider.name === 'fake' ? orders.getByToken(db, path.slice(10)) : null;
      if (!o) throw new HttpError(404, 'Not found');
      if (method === 'POST') {
        await fulfillPaid(o.token, `fake_${o.token}`);
        setCookie('basket', '', { maxAge: 0, httpOnly: false });
        return redirect(`/thanks/${o.token}`);
      }
      return send_(200, page('Test payment', v.fakePayPage(o, currency)));
    }
    if (method === 'POST' && path === '/webhook/stripe') {
      const raw = (await readBody(req, FORM_LIMIT)).toString();
      let ev;
      try { ev = provider.parseWebhook(raw, req.headers['stripe-signature']); } catch { throw new HttpError(400, 'Bad signature'); }
      if (ev?.type === 'paid') await fulfillPaid(ev.token, ev.ref);
      return send_(200, 'ok', { 'Content-Type': 'text/plain' });
    }

    // ---------- back office ----------
    if (path === '/admin/login') {
      if (method === 'GET') return send_(200, page('Log in', v.loginPage(), { admin: false }));
      const f = await form();
      const ip = req.socket.remoteAddress ?? '?';
      if (!limiter.hit(ip)) return send_(429, page('Log in', v.loginPage('Too many attempts. Try again in a few minutes.')));
      if (!auth.checkLogin(users, f.user, f.password)) return send_(401, page('Log in', v.loginPage('Wrong name or password.')));
      setCookie('session', auth.signSession(f.user, config.sessionKey), { strict: true, maxAge: auth.SESSION_MS / 1000 });
      return redirect('/admin');
    }
    if (path.startsWith('/admin')) {
      if (!user) return redirect('/admin/login');
      const apage = (title, body) => page(title, body, { admin: true });
      if (method === 'POST' && path === '/admin/logout') { setCookie('session', '', { strict: true, maxAge: 0 }); return redirect('/admin/login'); }
      if (method === 'GET' && path === '/admin') {
        return send_(200, apage('Orders', v.adminOrdersPage({ paid: orders.listByStatus(db, 'paid'), shipped: orders.listByStatus(db, 'shipped'), currency })));
      }
      if (method === 'POST' && (m = path.match(/^\/admin\/orders\/(\d+)\/ship$/))) {
        try { orders.markShipped(db, Number(m[1])); } catch { return redirect('/admin'); }
        await notify(mailer.shippedEmail(orders.getById(db, Number(m[1])), { shopName: config.shopName }));
        return redirect('/admin');
      }
      if (method === 'GET' && path === '/admin/products') return send_(200, apage('Products', v.adminProductsPage(catalog.listAll(db), currency)));
      if (method === 'GET' && path === '/admin/products/new') return send_(200, apage('New product', v.adminProductForm({})));
      if (method === 'GET' && (m = path.match(/^\/admin\/products\/(\d+)$/))) {
        const p = catalog.getAny(db, Number(m[1]));
        if (!p) throw new HttpError(404, 'Not found');
        return send_(200, apage(p.name, v.adminProductForm({ product: p })));
      }
      if (method === 'POST' && (path === '/admin/products' || (m = path.match(/^\/admin\/products\/(\d+)$/)))) {
        const f = await form();
        const id = m ? Number(m[1]) : null;
        const existing = id ? catalog.getAny(db, id) : null;
        if (id && !existing) throw new HttpError(404, 'Not found');
        try {
          const tea = catalog.TEA_CATEGORIES.includes(f.category);
          let variants;
          if (tea && f.sizes) {
            variants = [0, 1, 2].filter(i => String(f[`price_${i}`] ?? '').trim() !== '').map(i => ({
              id: Number(f[`id_${i}`]) || undefined, label: catalog.SIZES[i], priceCents: parseMoney(f[`price_${i}`]), stock: parseStock(f[`stock_${i}`]) }));
          } else {
            variants = [{ id: Number(f.id_one) || existing?.variants[0]?.id, label: '', priceCents: parseMoney(f.price_one ?? f.price_0), stock: parseStock(f.stock_one ?? f.stock_0) }];
          }
          const data = { name: f.name, category: f.category, description: f.description ?? '', image: f.image ?? '', hidden: !!f.hidden, variants };
          if (id) catalog.updateProduct(db, id, data); else catalog.createProduct(db, data);
        } catch (e) {
          const values = { id, name: f.name, category: f.category, description: f.description, image: f.image, hidden: !!f.hidden, sized: !!f.sizes,
            variants: existing?.variants ?? [{ label: '', priceCents: 0, stock: 0 }] };
          return send_(400, apage('Product', v.adminProductForm({ product: existing, error: e.message, values })));
        }
        return redirect('/admin/products');
      }
      if (method === 'POST' && path === '/admin/upload') {
        const ext = IMAGE_TYPES[String(req.headers['content-type']).split(';')[0]];
        if (!ext || !config.uploadDir) return send_(400, 'Please choose a JPG, PNG or WebP photo.', { 'Content-Type': 'text/plain' });
        const buf = await readBody(req, UPLOAD_LIMIT);
        const magic = { jpg: [0xff, 0xd8], png: [0x89, 0x50], webp: [0x52, 0x49] }[ext];
        if (buf[0] !== magic[0] || buf[1] !== magic[1]) return send_(400, 'That file is not a valid photo.', { 'Content-Type': 'text/plain' });
        mkdirSync(config.uploadDir, { recursive: true });
        const name = `${randomBytes(16).toString('hex')}.${ext}`;
        writeFileSync(join(config.uploadDir, name), buf);
        return send_(200, JSON.stringify({ path: `/uploads/${name}` }), { 'Content-Type': 'application/json' });
      }
      if (path === '/admin/settings') {
        if (method === 'POST') {
          try { setSetting(db, 'shipping_cents', parseMoney((await form()).shipping)); } catch (e) {
            return send_(400, apage('Settings', `<p class="err">${v.esc(e.message)}</p>`));
          }
          return redirect('/admin/settings?saved=1');
        }
        return send_(200, apage('Settings', v.adminSettingsPage({ shippingCents: Number(getSetting(db, 'shipping_cents', orders.DEFAULT_SHIPPING_CENTS)), currency, saved: url.searchParams.has('saved') })));
      }
    }
    throw new HttpError(404, 'Not found');
  }

  const server = http.createServer(async (req, res) => {
    try { await handle(req, res); } catch (e) {
      const status = e.status ?? 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(v.layout({ title: 'Oops', shopName: config.shopName, body: `<h1>${status === 404 ? 'Not found' : 'Something went wrong'}</h1><p><a href="/">Back to the shop</a></p>` }));
      }
    }
  });

  return { config, listen: (port) => server.listen(port), server };
}
