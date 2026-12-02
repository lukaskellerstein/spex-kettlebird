// The web application: routing for the shop and the back office.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import * as shop from './shop.js';
import * as auth from './auth.js';
import * as pay from './payment.js';
import * as mail from './mail.js';
import * as v from './views.js';
import { HttpError, cookieHeader, parseCookies, parseForm, readBody, redirect, send, sendHtml } from './util.js';

const BASKET_COOKIE = 'kb_basket';
const PUBLIC_DIR = path.join(ROOT, 'public');
const MIME = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const FLASH = {
  saved: 'Saved.', shipped: 'Marked as shipped. The customer got an email.', hidden: 'The product is now hidden.',
  shown: 'The product is visible again.', added: 'Added to your basket.',
};

// Someone could fill the shelf with unpaid orders to block real customers: allow only a few per address.
const recentOrders = new Map();
function tooManyOrders(ip) {
  const now = Date.now();
  const list = (recentOrders.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  recentOrders.set(ip, list);
  if (list.length >= 8) return true;
  list.push(now);
  return false;
}

function sniffImage(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  return null;
}

export function createApp(db) {
  const routes = [];
  const route = (method, pattern, handler) => {
    routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '/?$'), handler });
  };

  // ----- helpers -----
  const basketOf = (ctx) => shop.parseBasket(ctx.cookies[BASKET_COOKIE]);
  const basketCookie = (map) => cookieHeader(BASKET_COOKIE, shop.serializeBasket(map), { maxAge: 60 * 60 * 24 * 14 });
  const clearBasket = () => cookieHeader(BASKET_COOKIE, '', { maxAge: 0 });
  const categories = () => shop.listCategories(db);

  function page(ctx, title, body, status = 200, headers = {}) {
    const count = shop.priceBasket(db, basketOf(ctx)).count;
    const flash = FLASH[ctx.url.searchParams.get('msg')];
    sendHtml(ctx.res, v.layout({ title, body, basketCount: count, categories: categories(), flash }), status, headers);
  }

  function adminPage(ctx, title, body, status = 200) {
    const flash = FLASH[ctx.url.searchParams.get('msg')];
    sendHtml(ctx.res, v.adminLayout({ title, body, admin: ctx.session.admin, csrf: ctx.session.csrf,
      counts: shop.orderCounts(db), flash }), status);
  }

  /** A payment arrived: mark paid, and send the confirmation exactly once. */
  async function completePayment(orderId) {
    if (shop.markPaid(db, orderId)) await mail.sendOrderConfirmation(shop.getOrder(db, orderId));
  }

  const notFound = (ctx) => page(ctx, 'Not found', v.messagePage('We could not find that page', 'The page may have moved, or the tea may be gone.'), 404);

  // ----- shop -----
  route('GET', '/', (ctx) => {
    page(ctx, '', v.homePage(categories(), shop.listProducts(db)));
  });

  route('GET', '/c/:slug', (ctx) => {
    const category = categories().find((c) => c.slug === ctx.params.slug);
    if (!category) return notFound(ctx);
    page(ctx, category.name, v.categoryPage(category, shop.listProducts(db, { categorySlug: category.slug })));
  });

  route('GET', '/p/:slug', (ctx) => {
    const p = shop.getProduct(db, { slug: ctx.params.slug });
    if (!p) return notFound(ctx);
    page(ctx, p.name, v.productPage(p));
  });

  route('POST', '/basket/add', async (ctx) => {
    const { fields } = await parseForm(ctx.req);
    const variantId = Number(fields.variant);
    const row = db.prepare(`SELECT v.*, p.active AS pa FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`).get(variantId);
    if (!row || !row.active || !row.pa || row.stock <= 0) {
      return redirect(ctx.res, '/basket');
    }
    const basket = basketOf(ctx);
    const qty = Math.max(1, Math.min(shop.MAX_QTY, parseInt(fields.qty, 10) || 1));
    basket.set(variantId, Math.min(row.stock, (basket.get(variantId) || 0) + qty));
    redirect(ctx.res, '/basket?msg=added', { 'Set-Cookie': basketCookie(basket) });
  });

  route('GET', '/basket', (ctx) => {
    const priced = shop.priceBasket(db, basketOf(ctx));
    page(ctx, 'Basket', v.basketPage(priced), 200, { 'Set-Cookie': basketCookie(shop.basketToMap(priced.lines)) });
  });

  route('POST', '/basket/update', async (ctx) => {
    const { fields } = await parseForm(ctx.req);
    const basket = basketOf(ctx);
    for (const id of basket.keys()) {
      if (`qty_${id}` in fields) {
        const q = Math.max(0, Math.min(shop.MAX_QTY, parseInt(fields[`qty_${id}`], 10) || 0));
        if (q === 0) basket.delete(id); else basket.set(id, q);
      }
    }
    redirect(ctx.res, '/basket', { 'Set-Cookie': basketCookie(basket) });
  });

  route('GET', '/checkout', (ctx) => {
    const priced = shop.priceBasket(db, basketOf(ctx));
    if (!priced.lines.length) return redirect(ctx.res, '/basket');
    if (priced.problems.length) return redirect(ctx.res, '/basket', { 'Set-Cookie': basketCookie(shop.basketToMap(priced.lines)) });
    page(ctx, 'Checkout', v.checkoutPage(priced));
  });

  route('POST', '/checkout', async (ctx) => {
    const { fields } = await parseForm(ctx.req);
    const priced = shop.priceBasket(db, basketOf(ctx));
    if (!priced.lines.length) return redirect(ctx.res, '/basket');
    const { customer, errors } = shop.validateCustomer(fields);
    const values = { ...customer, country_ok: fields.country_ok };
    if (Object.keys(errors).length) return page(ctx, 'Checkout', v.checkoutPage(priced, values, errors), 422);
    if (tooManyOrders(ctx.ip)) return page(ctx, 'Checkout', v.checkoutPage(priced, values, {}, 'Too many orders from your connection. Please try again in a few minutes.'), 429);

    let order;
    try {
      order = shop.createOrder(db, customer, basketOf(ctx));
    } catch (e) {
      if (e instanceof shop.UserError) {
        const again = shop.priceBasket(db, basketOf(ctx));
        if (e.stockChanged || !again.lines.length) return redirect(ctx.res, '/basket', { 'Set-Cookie': basketCookie(shop.basketToMap(again.lines)) });
        return page(ctx, 'Checkout', v.checkoutPage(again, values, {}, e.message), 409);
      }
      throw e;
    }
    try {
      const started = await pay.startPayment(order);
      shop.setPaymentRef(db, order.id, config.paymentProvider, started.ref);
      redirect(ctx.res, started.url, { 'Set-Cookie': clearBasket() });
    } catch (e) {
      console.error('[checkout] payment start failed:', e.message);
      shop.cancelUnpaid(db, order.id);
      page(ctx, 'Checkout', v.checkoutPage(priced, values, {}, 'We could not reach the payment service. Nothing was charged. Please try again in a moment.'), 502);
    }
  });

  route('GET', '/order/:token', async (ctx) => {
    let order = shop.getOrderByToken(db, ctx.params.token);
    if (!order) return notFound(ctx);
    if (order.status === 'awaiting_payment' && (await pay.checkPayment(order)) === 'paid') {
      await completePayment(order.id);
      order = shop.getOrder(db, order.id);
    }
    page(ctx, `Order ${order.number}`, v.orderPage(order, { canPay: order.status === 'awaiting_payment' }));
  });

  route('POST', '/order/:token/pay', async (ctx) => {
    const order = shop.getOrderByToken(db, ctx.params.token);
    if (!order) return notFound(ctx);
    if (order.status !== 'awaiting_payment') return redirect(ctx.res, `/order/${order.token}`);
    try {
      const started = await pay.startPayment(order);
      shop.setPaymentRef(db, order.id, config.paymentProvider, started.ref);
      redirect(ctx.res, started.url);
    } catch (e) {
      console.error('[pay] could not start payment:', e.message);
      page(ctx, `Order ${order.number}`, v.orderPage(order, { canPay: true, notice: 'We could not reach the payment service. Please try again.' }), 502);
    }
  });

  route('POST', '/order/:token/cancel', (ctx) => {
    const order = shop.getOrderByToken(db, ctx.params.token);
    if (!order) return notFound(ctx);
    shop.cancelUnpaid(db, order.id);
    redirect(ctx.res, `/order/${order.token}`);
  });

  // Test-mode payment page. It exists only while PAYMENT_PROVIDER=mock, otherwise anyone could "pay" for free.
  route('GET', '/pay/mock/:token', (ctx) => {
    const order = config.paymentProvider === 'mock' && shop.getOrderByToken(db, ctx.params.token);
    if (!order) return notFound(ctx);
    if (order.status !== 'awaiting_payment') return redirect(ctx.res, `/order/${order.token}`);
    page(ctx, 'Test payment', v.mockPayPage(order));
  });

  route('POST', '/pay/mock/:token', async (ctx) => {
    const order = config.paymentProvider === 'mock' && shop.getOrderByToken(db, ctx.params.token);
    if (!order) return notFound(ctx);
    const { fields } = await parseForm(ctx.req);
    if (order.status === 'awaiting_payment') {
      if (fields.result === 'paid') await completePayment(order.id);
      else shop.cancelUnpaid(db, order.id);
    }
    redirect(ctx.res, `/order/${order.token}`);
  });

  route('POST', '/webhooks/stripe', async (ctx) => {
    const body = (await readBody(ctx.req, 1024 * 1024)).toString('utf8');
    const event = pay.parseStripeWebhook(body, ctx.req.headers['stripe-signature']);
    if (!event) return send(ctx.res, 400, 'bad signature');
    const s = event.data?.object;
    if (s && (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded')) {
      const order = shop.getOrder(db, Number(s.client_reference_id));
      if (order && s.payment_status === 'paid' && s.amount_total === order.total_cents) await completePayment(order.id);
    }
    send(ctx.res, 200, 'ok');
  });

  // ----- static files and uploaded photos -----
  function serveFile(ctx, dir, name, cache) {
    if (!/^[\w.-]+$/.test(name) || name.startsWith('.')) return notFound(ctx);
    const file = path.join(dir, name);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return notFound(ctx);
    send(ctx.res, 200, fs.readFileSync(file), {
      'Content-Type': MIME[path.extname(name)] || 'application/octet-stream',
      'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff',
    });
  }
  route('GET', '/static/:name', (ctx) => serveFile(ctx, PUBLIC_DIR, ctx.params.name, 'public, max-age=300'));
  route('GET', '/uploads/:name', (ctx) => serveFile(ctx, path.join(config.dataDir, 'uploads'), ctx.params.name, 'public, max-age=86400'));
  route('GET', '/healthz', (ctx) => send(ctx.res, 200, 'ok'));

  // ----- back office -----
  const admin = (method, pattern, handler) => {
    route(method, pattern, async (ctx) => {
      const session = auth.currentAdmin(db, ctx.req);
      if (!session) return redirect(ctx.res, '/admin/login');
      ctx.session = session;
      if (method === 'POST') {
        // Forms (also multipart ones) carry a secret token that only a page of ours can know.
        ctx.form = await parseForm(ctx.req, 6 * 1024 * 1024);
        const given = Buffer.from(String(ctx.form.fields._csrf || ''));
        const want = Buffer.from(session.csrf);
        if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) throw new HttpError(403, 'This form expired. Go back, reload the page and try again.');
      }
      return handler(ctx);
    });
  };

  route('GET', '/admin/login', (ctx) => {
    if (auth.currentAdmin(db, ctx.req)) return redirect(ctx.res, '/admin');
    sendHtml(ctx.res, v.loginPage());
  });

  route('POST', '/admin/login', async (ctx) => {
    const { fields } = await parseForm(ctx.req);
    const r = auth.login(db, ctx.ip, fields.email || '', fields.password || '');
    if (r.error) return sendHtml(ctx.res, v.loginPage(r.error), 401);
    redirect(ctx.res, '/admin', { 'Set-Cookie': cookieHeader(auth.SESSION_COOKIE, r.token, { maxAge: r.maxAge }) });
  });

  admin('POST', '/admin/logout', (ctx) => {
    auth.logout(db, ctx.session.token);
    redirect(ctx.res, '/admin/login', { 'Set-Cookie': cookieHeader(auth.SESSION_COOKIE, '', { maxAge: 0 }) });
  });

  admin('GET', '/admin', (ctx) => {
    const filter = ['open', 'shipped', 'unpaid', 'all'].includes(ctx.url.searchParams.get('show')) ? ctx.url.searchParams.get('show') : 'open';
    adminPage(ctx, 'Orders', v.adminOrdersPage(shop.listOrders(db, { filter }), filter, shop.orderCounts(db)));
  });

  admin('GET', '/admin/orders/:id', (ctx) => {
    const o = shop.getOrder(db, Number(ctx.params.id));
    if (!o) throw new HttpError(404, 'No such order');
    shop.markSeen(db, o.id);
    adminPage(ctx, `Order ${o.number}`, v.adminOrderPage(o, ctx.session.csrf));
  });

  admin('POST', '/admin/orders/:id/ship', async (ctx) => {
    const id = Number(ctx.params.id);
    if (shop.markShipped(db, id)) await mail.sendShipped(shop.getOrder(db, id));
    redirect(ctx.res, `/admin/orders/${id}?msg=shipped`);
  });

  admin('GET', '/admin/products', (ctx) => {
    adminPage(ctx, 'Products', v.adminProductsPage(shop.listProducts(db, { admin: true }), ctx.session.csrf));
  });

  admin('GET', '/admin/products/new', (ctx) => {
    adminPage(ctx, 'New product', v.adminProductForm({ categories: categories(), csrf: ctx.session.csrf }));
  });

  admin('GET', '/admin/products/:id', (ctx) => {
    const p = shop.getProduct(db, { id: Number(ctx.params.id), admin: true });
    if (!p) throw new HttpError(404, 'No such product');
    adminPage(ctx, p.name, v.adminProductForm({ product: p, categories: categories(), csrf: ctx.session.csrf }));
  });

  async function saveProductFromForm(ctx, id) {
    const { fields, files } = ctx.form;
    const cats = categories();
    const cat = cats.find((c) => String(c.id) === String(fields.categoryId));
    const variants = cat && cat.slug === 'teaware'
      ? [{ price: fields.price, stock: fields.stock, active: true }]
      : shop.SIZES.map((g) => ({ grams: g, price: fields[`price_${g}`], stock: fields[`stock_${g}`], active: fields[`active_${g}`] === 'on' }));
    const input = { id, name: fields.name, description: fields.description, categoryId: fields.categoryId, active: fields.active === 'on', variants };

    let imageName = null;
    const img = files.image;
    const formBack = (error, status = 422) => {
      const product = id ? shop.getProduct(db, { id, admin: true }) : undefined;
      adminPage(ctx, 'Product', v.adminProductForm({ product, categories: cats, csrf: ctx.session.csrf, error,
        values: { name: fields.name, description: fields.description, categoryId: fields.categoryId, active: input.active,
          variants: variants.map((x) => ({ ...x })) } }), status);
    };
    if (img) {
      const ext = sniffImage(img.data);
      if (!ext) return formBack('The photo must be a JPEG, PNG or WebP picture.');
      if (img.data.length > 4 * 1024 * 1024) return formBack('The photo is too big (4 MB at most).');
      imageName = `${crypto.randomBytes(12).toString('hex')}${ext}`;
    }
    try {
      input.image = imageName;
      const savedId = shop.saveProduct(db, input);
      if (imageName) {
        const dir = path.join(config.dataDir, 'uploads');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, imageName), img.data);
      }
      redirect(ctx.res, `/admin/products/${savedId}?msg=saved`);
    } catch (e) {
      if (e instanceof shop.UserError) return formBack(e.message);
      throw e;
    }
  }

  admin('POST', '/admin/products', (ctx) => saveProductFromForm(ctx, null));
  admin('POST', '/admin/products/:id', (ctx) => saveProductFromForm(ctx, Number(ctx.params.id)));
  admin('POST', '/admin/products/:id/hide', (ctx) => { shop.setProductActive(db, Number(ctx.params.id), false); redirect(ctx.res, '/admin/products?msg=hidden'); });
  admin('POST', '/admin/products/:id/show', (ctx) => { shop.setProductActive(db, Number(ctx.params.id), true); redirect(ctx.res, '/admin/products?msg=shown'); });

  // ----- dispatcher -----
  return async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const ctx = { req, res, url, db, cookies: parseCookies(req.headers.cookie), ip: req.socket.remoteAddress || '' };
    try {
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      let matchedPath = false;
      for (const r of routes) {
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        matchedPath = true;
        if (r.method !== method) continue;
        ctx.params = { ...m.groups };
        for (const k of Object.keys(ctx.params)) ctx.params[k] = decodeURIComponent(ctx.params[k]);
        return await r.handler(ctx);
      }
      if (matchedPath) return send(res, 405, 'Method not allowed');
      notFound(ctx);
    } catch (e) {
      if (res.headersSent) { res.end(); return; }
      if (e instanceof HttpError) {
        return sendHtml(res, v.layout({ title: 'Problem', body: v.messagePage(e.status === 404 ? 'Not found' : 'Something is not right', e.message) }), e.status);
      }
      console.error(e);
      sendHtml(res, v.layout({ title: 'Error', body: v.messagePage('Something went wrong', 'Please try again. If it keeps happening, tell us.') }), 500);
    }
  };
}
