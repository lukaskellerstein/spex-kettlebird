import http from 'node:http';
import crypto from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, ROOT } from './config.js';
import { all, get, run, tx } from './db.js';
import {
  Router, parseRequest, parseCookies, html, redirect, cookie, sign, unsign, esc, money,
} from './web.js';
import * as store from './store.js';
import * as v from './views.js';
import * as av from './admin-views.js';
import * as orders from './orders.js';
import { provider, verifyStripeWebhook } from './payment.js';
import './seed.js'; // makes sure the product kinds exist

const router = new Router();
const MIME = { '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

// ---------- helpers ----------
const ctxPage = (ctx, title, body, extra = {}) =>
  html(v.layout(title, body, { basketCount: store.readBasket(ctx.cookies).reduce((s, l) => s + l.qty, 0), cats: store.categories(), ...extra }));
const notFound = (ctx) => ({ ...ctxPage(ctx, 'Not found', v.messagePage('Not found', '<p><a href="/">Back to the shop</a></p>')), status: 404 });
const basketCookie = (lines) => ({ 'set-cookie': cookie('kb_basket', store.writeBasket(lines), { maxAge: 60 * 60 * 24 * 14 }) });
const flashOf = (url) => url.searchParams.get('msg') || '';

// ---------- storefront ----------
router.get('/', (ctx) => {
  const groups = store.categories().map((cat) => ({ cat, products: store.visibleProducts(cat.id) }));
  return ctxPage(ctx, 'Loose-leaf tea', v.homePage(groups), { flash: flashOf(ctx.url) });
});
router.get('/category/:slug', (ctx) => {
  const cat = store.categoryBySlug(ctx.params.slug);
  return cat ? ctxPage(ctx, cat.name, v.categoryPage(cat, store.visibleProducts(cat.id))) : notFound(ctx);
});
router.get('/product/:id', (ctx) => {
  const p = store.productById(Number(ctx.params.id));
  return p ? ctxPage(ctx, p.name, v.productPage(p), { flash: flashOf(ctx.url) }) : notFound(ctx);
});

router.post('/basket/add', (ctx) => {
  const variantId = Number(ctx.form.variant), qty = Math.max(1, Math.min(20, Number(ctx.form.qty) || 1));
  const row = get('SELECT v.id, v.stock, p.id AS pid FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ? AND p.hidden = 0', variantId);
  if (!row) return redirect('/?msg=' + encodeURIComponent('That item is not available.'));
  const lines = store.readBasket(ctx.cookies);
  const line = lines.find((l) => l.variantId === variantId);
  if (line) line.qty = Math.min(20, line.qty + qty); else lines.push({ variantId, qty });
  const over = (line?.qty ?? qty) > row.stock;
  return redirect(over ? `/basket?msg=${encodeURIComponent('We only have ' + row.stock + ' of that in stock.')}` : '/basket', basketCookie(lines));
});
router.get('/basket', (ctx) => {
  const items = store.resolveBasket(store.readBasket(ctx.cookies));
  return ctxPage(ctx, 'Basket', v.basketPage(items, store.totals(items)), { flash: flashOf(ctx.url) });
});
router.post('/basket/update', (ctx) => {
  const lines = [];
  for (const [k, val] of Object.entries(ctx.form)) {
    const m = /^qty_(\d+)$/.exec(k);
    if (m) lines.push({ variantId: Number(m[1]), qty: Math.max(0, Math.min(20, Number(val) || 0)) });
  }
  return redirect('/basket', basketCookie(lines));
});

// ---------- checkout ----------
router.get('/checkout', (ctx) => {
  const items = store.resolveBasket(store.readBasket(ctx.cookies)).filter((i) => i.qty > 0);
  if (!items.length) return redirect('/basket');
  return ctxPage(ctx, 'Checkout', v.checkoutPage(items, store.totals(items)));
});
router.post('/checkout', async (ctx) => {
  const items = store.resolveBasket(store.readBasket(ctx.cookies)).filter((i) => i.qty > 0);
  if (!items.length) return redirect('/basket');
  const bad = orders.validateCustomer(ctx.form);
  if (bad) return ctxPage(ctx, 'Checkout', v.checkoutPage(items, store.totals(items), ctx.form, bad));
  let order;
  try { order = orders.createOrder(items, ctx.form); }
  catch (err) { return ctxPage(ctx, 'Checkout', v.checkoutPage(items, store.totals(items), ctx.form, err.message)); }
  try {
    const started = await provider().start(order, orders.orderItems(order.id));
    if (started.ref) run('UPDATE orders SET payment_ref = ? WHERE id = ?', started.ref, order.id);
    return redirect(started.redirectUrl);
  } catch (err) {
    console.error('Payment start failed:', err.message);
    orders.cancelOrder(order.id);
    return ctxPage(ctx, 'Checkout', v.checkoutPage(items, store.totals(items), ctx.form, 'The payment service is not reachable right now. Please try again in a moment.'));
  }
});

// Fake payment page for PAYMENT_PROVIDER=test
router.get('/pay/test/:id', (ctx) => {
  const o = orders.orderByPublicId(ctx.params.id);
  if (!o || config.paymentProvider !== 'test') return notFound(ctx);
  return ctxPage(ctx, 'Test payment', v.messagePage('Test payment page',
    `<p>This is a <b>pretend</b> payment page. No money moves.</p><p>Order total: <b>${money(o.total_cents)}</b></p>
     <form method="post" action="/pay/test/${esc(o.public_id)}" class="inline"><button class="btn" name="result" value="pay">Pay (pretend)</button>
     <button class="btn secondary" name="result" value="fail">Cancel payment</button></form>`));
});
router.post('/pay/test/:id', async (ctx) => {
  const o = orders.orderByPublicId(ctx.params.id);
  if (!o || config.paymentProvider !== 'test') return notFound(ctx);
  if (ctx.form.result === 'pay') { await orders.markPaid(o.public_id, 'test-' + crypto.randomBytes(4).toString('hex')); return redirect(`/order/${o.public_id}`); }
  return redirect(`/order/${o.public_id}/cancel`);
});

router.get('/order/:id', async (ctx) => {
  let o = orders.orderByPublicId(ctx.params.id);
  if (!o) return notFound(ctx);
  const session = ctx.url.searchParams.get('session');
  if (o.status === 'pending' && session && config.paymentProvider === 'stripe') {
    try {
      const paid = await provider().verify(session);
      if (paid && paid.publicId === o.public_id) { await orders.markPaid(o.public_id, paid.ref); o = orders.orderByPublicId(o.public_id); }
    } catch (err) { console.error('Stripe verify failed:', err.message); }
  }
  const items = orders.orderItems(o.id);
  const cleared = { 'set-cookie': cookie('kb_basket', sign(''), { maxAge: 0 }) };
  const paid = o.status === 'paid' || o.status === 'shipped';
  const body = paid
    ? `<p>Thank you, ${esc(o.name)}! We have your payment and sent a confirmation to <b>${esc(o.email)}</b>.</p>
       <pre class="summary">${esc(orders.summaryText(o, items))}</pre>
       <p>We will ship to ${esc(o.address)}, ${esc(o.postcode)} ${esc(o.city)}. Reference: <code>${esc(o.public_id)}</code></p>`
    : o.status === 'cancelled'
      ? '<p>This order was cancelled. <a href="/basket">Go back to your basket.</a></p>'
      : '<p>We are waiting for the payment to be confirmed. Refresh this page in a moment.</p>';
  const page = ctxPage(ctx, 'Your order', v.messagePage(paid ? 'Order confirmed' : 'Your order', body));
  if (paid) page.headers['set-cookie'] = cleared['set-cookie'];
  return page;
});
router.get('/order/:id/cancel', (ctx) => {
  const o = orders.orderByPublicId(ctx.params.id);
  if (o) orders.cancelOrder(o.id);
  return ctxPage(ctx, 'Payment cancelled', v.messagePage('Payment cancelled', '<p>Nothing was charged. <a href="/basket">Back to your basket</a>.</p>'));
});

router.post('/webhooks/stripe', async (ctx) => {
  const ev = verifyStripeWebhook(ctx.raw, ctx.req.headers['stripe-signature']);
  if (!ev) return { status: 400, headers: {}, body: 'bad signature' };
  if (ev.type === 'checkout.session.completed' && ev.data.object.payment_status === 'paid')
    await orders.markPaid(ev.data.object.client_reference_id, ev.data.object.id);
  return { status: 200, headers: {}, body: 'ok' };
});

// ---------- back office ----------
const loginFails = new Map();
const adminUser = (ctx) => {
  const val = unsign(ctx.cookies.kb_admin);
  if (!val) return null;
  const [user, exp] = val.split('|');
  return Number(exp) > Date.now() && config.admins[user] !== undefined ? user : null;
};
const adminPage = (ctx, title, body, extra = {}) => html(v.layout(title, body, { admin: true, ...extra }));
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest(); return crypto.timingSafeEqual(x, y); };

router.get('/admin/login', (ctx) => html(v.layout('Log in', av.loginPage(), { admin: true })));
router.post('/admin/login', (ctx) => {
  const ip = ctx.req.socket.remoteAddress, f = loginFails.get(ip) ?? { n: 0, at: 0 };
  if (f.n >= 8 && Date.now() - f.at < 15 * 60_000) return html(v.layout('Log in', av.loginPage('Too many attempts. Wait 15 minutes.'), { admin: true }), 429);
  const user = String(ctx.form.user ?? ''), pw = String(ctx.form.password ?? '');
  const expected = Object.hasOwn(config.admins, user) ? config.admins[user] : null;
  if (expected === null || !safeEq(pw, expected)) {
    loginFails.set(ip, { n: f.n + 1, at: Date.now() });
    return html(v.layout('Log in', av.loginPage('Wrong name or password.'), { admin: true }), 401);
  }
  loginFails.delete(ip);
  return redirect('/admin', { 'set-cookie': cookie('kb_admin', sign(`${user}|${Date.now() + 12 * 3600_000}`), { maxAge: 12 * 3600 }) });
});
router.post('/admin/logout', () => redirect('/admin/login', { 'set-cookie': cookie('kb_admin', '', { maxAge: 0 }) }));

router.get('/admin', (ctx) => {
  const show = ctx.url.searchParams.get('show') || 'new';
  const where = show === 'new' ? `WHERE status = 'paid'` : show === 'shipped' ? `WHERE status = 'shipped'` : `WHERE status != 'pending'`;
  return adminPage(ctx, 'Orders', av.ordersPage(all(`SELECT * FROM orders ${where} ORDER BY id DESC LIMIT 200`), show), { flash: flashOf(ctx.url) });
});
router.get('/admin/orders/:id', (ctx) => {
  const o = get('SELECT * FROM orders WHERE id = ?', Number(ctx.params.id));
  return o ? adminPage(ctx, 'Order', av.orderDetail(o, all('SELECT * FROM order_items WHERE order_id = ?', o.id))) : notFound(ctx);
});
router.post('/admin/orders/:id/ship', async (ctx) => {
  await orders.markShipped(Number(ctx.params.id));
  return redirect('/admin?msg=' + encodeURIComponent('Marked as shipped. The customer was emailed.'));
});

router.get('/admin/products', (ctx) => adminPage(ctx, 'Products', av.productsPage(store.allProductsAdmin()), { flash: flashOf(ctx.url) }));
router.get('/admin/products/new', (ctx) => adminPage(ctx, 'New product', av.productForm({ variants: [] }, store.categories())));
router.get('/admin/products/:id', (ctx) => {
  const p = store.productById(Number(ctx.params.id), { includeHidden: true });
  return p ? adminPage(ctx, p.name, av.productForm(p, store.categories())) : notFound(ctx);
});

const IMG = [[[0xff, 0xd8, 0xff], 'jpg'], [[0x89, 0x50, 0x4e, 0x47], 'png'], [[0x52, 0x49, 0x46, 0x46], 'webp']];
function saveImage(file) {
  if (!file || !file.data.length) return null;
  if (file.data.length > 5 * 1024 * 1024) throw new Error('The photo is larger than 5 MB.');
  const ext = IMG.find(([sig]) => sig.every((b, i) => file.data[i] === b))?.[1];
  if (!ext) throw new Error('The photo must be a JPG, PNG or WebP picture.');
  mkdirSync(config.uploadDir, { recursive: true });
  const name = crypto.randomBytes(8).toString('hex') + '.' + ext;
  writeFileSync(path.join(config.uploadDir, name), file.data);
  return name;
}
const cents = (s) => (String(s ?? '').trim() === '' ? null : Math.round(Number(String(s).replace(',', '.')) * 100));

async function saveProduct(ctx, id) {
  const f = ctx.form;
  const cat = get('SELECT * FROM categories WHERE id = ?', Number(f.category_id));
  const render = (err) => adminPage(ctx, 'Product', av.productForm({ ...f, id, category_id: Number(f.category_id), hidden: f.hidden ? 1 : 0, variants: [] }, store.categories(), err));
  if (!cat || !String(f.name ?? '').trim()) return render('Please give the product a name.');
  // desired variants: tea -> per size; other -> one unsized (key 0)
  const want = new Map();
  for (const key of cat.is_tea ? store.SIZES : [0]) {
    const price = cents(f['price_' + key]);
    if (price === null) continue;
    const stock = f['stock_' + key] === '' || f['stock_' + key] === undefined ? 0 : Number(f['stock_' + key]);
    if (!Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0) return render('Prices and stock must be valid numbers.');
    want.set(key, { price, stock });
  }
  if (!want.size) return render(cat.is_tea ? 'Give at least one size a price.' : 'Please give a price.');
  let image;
  try { image = saveImage(ctx.files.image); } catch (err) { return render(err.message); }
  const pid = tx(() => {
    let pid = id;
    const hidden = f.hidden ? 1 : 0;
    if (pid) {
      run('UPDATE products SET category_id=?, name=?, description=?, hidden=? WHERE id=?', cat.id, f.name.trim(), f.description ?? '', hidden, pid);
      if (image) run('UPDATE products SET image=? WHERE id=?', image, pid);
    } else {
      pid = Number(run('INSERT INTO products (category_id, name, description, image, hidden) VALUES (?,?,?,?,?)', cat.id, f.name.trim(), f.description ?? '', image, hidden).lastInsertRowid);
    }
    const have = all('SELECT * FROM variants WHERE product_id = ?', pid);
    for (const h of have) {
      const k = h.size_g ?? 0;
      if (want.has(k)) { run('UPDATE variants SET price_cents=?, stock=? WHERE id=?', want.get(k).price, want.get(k).stock, h.id); want.get(k).done = true; }
      else run('DELETE FROM variants WHERE id=?', h.id);
    }
    for (const [k, w] of want) if (!w.done) run('INSERT INTO variants (product_id, size_g, price_cents, stock) VALUES (?,?,?,?)', pid, k || null, w.price, w.stock);
    return pid;
  });
  return redirect('/admin/products?msg=' + encodeURIComponent('Saved.'));
}
router.post('/admin/products/new', (ctx) => saveProduct(ctx, null));
router.post('/admin/products/:id', (ctx) => saveProduct(ctx, Number(ctx.params.id)));

// ---------- server ----------
function serveFile(dir, rel, res) {
  const file = path.resolve(dir, rel);
  if (!file.startsWith(path.resolve(dir) + path.sep) || !existsSync(file) || !statSync(file).isFile()) return false;
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' });
  res.end(readFileSync(file));
  return true;
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname.startsWith('/static/') && serveFile(path.join(ROOT, 'public'), url.pathname.slice(8), res)) return;
    if (req.method === 'GET' && url.pathname.startsWith('/uploads/') && serveFile(config.uploadDir, url.pathname.slice(9), res)) return;
    const m = router.match(req.method === 'HEAD' ? 'GET' : req.method, url.pathname);
    if (!m) { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }); res.end(v.layout('Not found', v.messagePage('Not found', '<p><a href="/">Back to the shop</a></p>'))); return; }
    const ctx = { req, url, params: m.params, cookies: parseCookies(req.headers.cookie), form: {}, files: {}, raw: Buffer.alloc(0) };
    Object.assign(ctx, await parseRequest(req));
    // Everything under /admin except the login page needs a logged-in admin.
    if (url.pathname.startsWith('/admin') && !url.pathname.startsWith('/admin/login') && !adminUser(ctx)) {
      res.writeHead(303, { location: '/admin/login' }); res.end(); return;
    }
    const out = await m.handler(ctx);
    res.writeHead(out.status, { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', ...out.headers });
    res.end(req.method === 'HEAD' ? '' : out.body);
  } catch (err) {
    console.error(err);
    res.writeHead(err.status || 500, { 'content-type': 'text/html; charset=utf-8' });
    res.end(v.layout('Error', v.messagePage('Something went wrong', '<p>Please try again. If it keeps happening, tell us.</p>')));
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(config.port, () => console.log(`${config.storeName} is running at ${config.baseUrl}  (back office: ${config.baseUrl}/admin)`));
}
