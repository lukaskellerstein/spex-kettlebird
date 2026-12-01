// The back office: orders, products, categories, settings. Every page needs a
// login. Every form carries a CSRF token, so another website cannot post here
// in the name of a logged-in user.

import {
  checkLogin,
  createSession,
  endSession,
  listUsers,
  LoginLimiter,
  sameToken,
  type Session,
  SESSION_COOKIE,
  sessionFor,
} from '../auth.ts';
import { backupBytes, backupName } from '../backup.ts';
import {
  addCategory,
  allProducts,
  categories,
  type Category,
  createProduct,
  imageType,
  type ProductInput,
  productById,
  setPhoto,
  updateCategory,
  updateProduct,
} from '../catalog.ts';
import type { Html } from '../html.ts';
import { type Ctx, cookie, field, type Handler, HttpError, intField, page, redirect, type Res, type Router, text } from '../http.ts';
import { emailsForOrder, retryEmail } from '../mail.ts';
import { listOrders, markShipped, type Order, orderById, orderCounts, orderItems, type OrderStatus, refundOrder } from '../orders.ts';
import type { Shop } from '../shop.ts';
import * as v from '../views/admin.ts';
import { adminLayout } from '../views/layout.ts';

const STATUSES: OrderStatus[] = ['paid', 'pending', 'shipped', 'cancelled'];
const PHOTO_LIMIT = 8 * 1024 * 1024;

const SAVED: Record<string, string> = {
  saved: 'Saved.',
  added: 'Added.',
  shipped: 'Marked as shipped. The customer gets an email.',
  refunded: 'Cancelled and refunded. The stock is back, and the customer gets an email.',
  retry: 'The email goes out again in a moment.',
};

/** Only follow "next" to a back office page, never to another site. */
function safeNext(next: string | null): string {
  return next && /^\/admin(\/|\?|$)/.test(next) && !next.startsWith('//') ? next : '/admin/orders';
}

export function adminRoutes(router: Router, shop: Shop): void {
  const { db, config, fmt } = shop;
  const limiter = new LoginLimiter();
  const secure = config.baseUrl.startsWith('https:');

  const render = (s: Session, title: string, body: Html, status = 200): Res =>
    page(
      adminLayout({ shopName: config.shopName, title, csrf: s.csrf, userEmail: s.user.email, toShip: orderCounts(shop).paid, body }),
      status,
    );

  const messages = (ctx: Ctx): string[] => {
    const m = SAVED[ctx.url.searchParams.get('n') ?? ''];
    return m ? [m] : [];
  };

  /** Wraps a handler: needs a login, and a valid CSRF token on POST. */
  const guard =
    (handler: (ctx: Ctx, s: Session) => Res | Promise<Res>): Handler =>
    async (ctx) => {
      const s = sessionFor(db, ctx.cookies[SESSION_COOKIE]);
      if (!s) {
        const next = ctx.method === 'GET' ? `?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}` : '';
        return redirect(`/admin/login${next}`);
      }
      if (ctx.method === 'POST') {
        const header = ctx.req.headers['x-csrf-token'];
        const token = typeof header === 'string' ? header : ((await ctx.form()).get('_csrf') ?? '');
        if (!sameToken(token, s.csrf)) throw new HttpError(403, 'This form is too old. Go back, reload the page, and try again.');
      }
      return handler(ctx, s);
    };

  // ---- Login ----

  const loginRender = (o: Parameters<typeof v.loginPage>[0], status = 200): Res =>
    page(adminLayout({ shopName: config.shopName, title: 'Log in', csrf: null, body: v.loginPage(o) }), status);

  router.get('/admin/login', (ctx) => {
    if (sessionFor(db, ctx.cookies[SESSION_COOKIE])) return redirect(safeNext(ctx.url.searchParams.get('next')));
    return loginRender({ next: ctx.url.searchParams.get('next') ?? '', noUsers: listUsers(db).length === 0 });
  });

  router.post('/admin/login', async (ctx) => {
    const form = await ctx.form();
    const email = field(form, 'email', 200).toLowerCase();
    const password = form.get('password') ?? '';
    const next = form.get('next') ?? '';
    const keys = [`ip:${ctx.ip}`, `email:${email}`];
    if (keys.some((k) => limiter.blocked(k))) {
      return loginRender({ email, next, error: 'Too many wrong tries. Wait 15 minutes, then try again.' }, 429);
    }
    const user = await checkLogin(db, email, password);
    if (!user) {
      keys.forEach((k) => limiter.fail(k));
      return loginRender({ email, next, error: 'The email or the password is wrong.' }, 401);
    }
    keys.forEach((k) => limiter.reset(k));
    const { token, maxAge } = createSession(db, user.id);
    ctx.setCookies.push(cookie(SESSION_COOKIE, token, { maxAge, secure, path: '/admin' }));
    return redirect(safeNext(next));
  });

  router.post(
    '/admin/logout',
    guard((ctx) => {
      endSession(db, ctx.cookies[SESSION_COOKIE]);
      ctx.setCookies.push(cookie(SESSION_COOKIE, '', { maxAge: 0, secure, path: '/admin' }));
      return redirect('/admin/login');
    }),
  );

  router.get('/admin', guard(() => redirect('/admin/orders')));

  // ---- Orders ----

  router.get(
    '/admin/orders',
    guard((ctx, s) => {
      const status = (ctx.url.searchParams.get('status') ?? 'paid') as OrderStatus;
      if (!STATUSES.includes(status)) return redirect('/admin/orders');
      const orders = listOrders(shop, status).map((o) => ({ ...o, items: orderItems(shop, o.id) }));
      return render(s, 'Orders', v.ordersPage(status, orders, orderCounts(shop), fmt));
    }),
  );

  const orderRender = (s: Session, order: Order, msgs: string[], error = '', status = 200): Res =>
    render(
      s,
      `Order ${order.id}`,
      v.orderDetailPage(order, orderItems(shop, order.id), emailsForOrder(db, order.id), fmt, s.csrf, msgs, error),
      status,
    );

  router.get(
    '/admin/orders/:id',
    guard((ctx, s) => {
      const order = orderById(shop, Number(ctx.params.id));
      if (!order) throw new HttpError(404, 'There is no such order.');
      return orderRender(s, order, messages(ctx));
    }),
  );

  router.post(
    '/admin/orders/:id/ship',
    guard(async (ctx) => {
      const id = Number(ctx.params.id);
      const form = await ctx.form();
      const shipped = markShipped(shop, id, field(form, 'tracking', 300));
      return redirect(`/admin/orders/${id}${shipped ? '?n=shipped' : ''}`);
    }),
  );

  router.post(
    '/admin/orders/:id/refund',
    guard(async (ctx, s) => {
      const order = orderById(shop, Number(ctx.params.id));
      if (!order) throw new HttpError(404, 'There is no such order.');
      const form = await ctx.form();
      if (form.get('confirm') !== '1') return orderRender(s, order, [], 'Tick the box to confirm. Nothing was refunded.', 400);
      let refunded;
      try {
        refunded = await refundOrder(shop, order.id);
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err);
        console.error(`refund of order ${order.id} failed:`, why);
        return orderRender(s, order, [], `The refund did not work, so nothing changed. ${why}`, 502);
      }
      return redirect(`/admin/orders/${order.id}${refunded ? '?n=refunded' : ''}`);
    }),
  );

  router.post(
    '/admin/emails/:id/retry',
    guard((ctx) => {
      const id = Number(ctx.params.id);
      retryEmail(db, id);
      void shop.mailer.kick();
      const row = db.get<{ order_id: number | null }>('SELECT order_id FROM emails WHERE id = ?', id);
      return redirect(row?.order_id ? `/admin/orders/${row.order_id}?n=retry` : '/admin/orders');
    }),
  );

  // ---- Products ----

  router.get(
    '/admin/products',
    guard((ctx, s) => render(s, 'Products', v.productsPage(allProducts(db), categories(db), fmt, messages(ctx)))),
  );

  /** Reads and checks the product form. */
  const readProductForm = (form: URLSearchParams, category: Category, cats: Category[]) => {
    const errors: Record<string, string> = {};
    const chosen = cats.find((c) => c.id === intField(form, 'category') && c.has_sizes === category.has_sizes) ?? category;
    const values: v.ProductValues = {
      name: field(form, 'name', 120),
      categoryId: chosen.id,
      description: (form.get('description') ?? '').trim().slice(0, 5000),
      hidden: form.get('hidden') === '1',
      variants: (category.has_sizes ? [50, 100, 250] : [0]).map((size) => ({
        sizeGrams: size,
        price: field(form, `price_${size}`, 20),
        stock: field(form, `stock_${size}`, 10),
        stockBefore: field(form, `before_${size}`, 10),
        active: form.get(`active_${size}`) === '1',
      })),
    };
    if (!values.name) errors.name = 'Please write a name.';
    const input: ProductInput = { name: values.name, categoryId: chosen.id, description: values.description, hidden: values.hidden, variants: [] };
    for (const vv of values.variants) {
      const price = vv.price === '' && !vv.active ? 0 : fmt.parseMoney(vv.price);
      const stock = vv.stock === '' && !vv.active ? 0 : /^\d{1,6}$/.test(vv.stock) ? Number(vv.stock) : null;
      if (price === null || (vv.active && price <= 0)) errors[`price_${vv.sizeGrams}`] = 'Write a price, like 7.50.';
      if (stock === null) errors[`stock_${vv.sizeGrams}`] = 'Write a whole number, 0 or more.';
      const before = /^-?\d{1,9}$/.test(vv.stockBefore) ? Number(vv.stockBefore) : null;
      input.variants.push({ sizeGrams: vv.sizeGrams, price: price ?? 0, stock: stock ?? 0, stockBefore: before, active: vv.active });
    }
    return { values, input, errors };
  };

  router.get(
    '/admin/products/new',
    guard((ctx, s) => {
      const cats = categories(db);
      const category = cats.find((c) => c.id === Number(ctx.url.searchParams.get('category'))) ?? cats[0];
      if (!category) return redirect('/admin/categories');
      return render(
        s,
        'New product',
        v.productFormPage({ product: null, values: v.emptyProductValues(category), categories: cats, csrf: s.csrf, errors: {}, messages: [], fmt }),
      );
    }),
  );

  router.post(
    '/admin/products/new',
    guard(async (ctx, s) => {
      const form = await ctx.form();
      const cats = categories(db);
      const category = cats.find((c) => c.id === intField(form, 'category'));
      if (!category) throw new HttpError(400, 'Please choose a category.');
      const { values, input, errors } = readProductForm(form, category, cats);
      if (Object.keys(errors).length) {
        return render(s, 'New product', v.productFormPage({ product: null, values, categories: cats, csrf: s.csrf, errors, messages: [], fmt }), 400);
      }
      const id = createProduct(db, input);
      return redirect(`/admin/products/${id}?n=added`);
    }),
  );

  router.get(
    '/admin/products/:id',
    guard((ctx, s) => {
      const product = productById(db, Number(ctx.params.id));
      if (!product) throw new HttpError(404, 'There is no such product.');
      return render(
        s,
        product.name,
        v.productFormPage({ product, values: v.productValues(product, fmt), categories: categories(db), csrf: s.csrf, errors: {}, messages: messages(ctx), fmt }),
      );
    }),
  );

  router.post(
    '/admin/products/:id',
    guard(async (ctx, s) => {
      const product = productById(db, Number(ctx.params.id));
      if (!product) throw new HttpError(404, 'There is no such product.');
      const cats = categories(db);
      const { values, input, errors } = readProductForm(await ctx.form(), product.category, cats);
      if (Object.keys(errors).length) {
        return render(s, product.name, v.productFormPage({ product, values, categories: cats, csrf: s.csrf, errors, messages: [], fmt }), 400);
      }
      updateProduct(db, product.id, input);
      return redirect(`/admin/products/${product.id}?n=saved`);
    }),
  );

  router.post(
    '/admin/products/:id/photo',
    guard(async (ctx) => {
      const product = productById(db, Number(ctx.params.id));
      if (!product) throw new HttpError(404, 'There is no such product.');
      const data = await ctx.body(PHOTO_LIMIT);
      const mime = imageType(data);
      if (!mime) return text('This is not a JPEG, PNG or WebP image.', 400);
      setPhoto(db, product.id, mime, data);
      return text('ok');
    }),
  );

  // ---- Categories ----

  const categoriesWithCounts = () =>
    db.all<Category & { products: number }>(
      `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS products
       FROM categories c ORDER BY c.sort, c.name`,
    );

  router.get(
    '/admin/categories',
    guard((ctx, s) => render(s, 'Categories', v.categoriesPage(categoriesWithCounts(), s.csrf, messages(ctx)))),
  );

  router.post(
    '/admin/categories',
    guard(async (ctx, s) => {
      const form = await ctx.form();
      const name = field(form, 'name', 60);
      if (!name) return render(s, 'Categories', v.categoriesPage(categoriesWithCounts(), s.csrf, [], 'Please write a name.'), 400);
      addCategory(db, name, form.get('kind') !== 'one');
      return redirect('/admin/categories?n=added');
    }),
  );

  router.post(
    '/admin/categories/:id',
    guard(async (ctx, s) => {
      const form = await ctx.form();
      const name = field(form, 'name', 60);
      const sort = intField(form, 'sort');
      if (!name || sort === null) {
        return render(s, 'Categories', v.categoriesPage(categoriesWithCounts(), s.csrf, [], 'Each category needs a name and a whole number for the order.'), 400);
      }
      updateCategory(db, Number(ctx.params.id), name, sort);
      return redirect('/admin/categories?n=saved');
    }),
  );

  // ---- Settings and backup ----

  const settingsRender = (s: Session, values: { shippingFee: string; freeFrom: string; infoText: string }, errors: Record<string, string>, msgs: string[], status = 200) =>
    render(
      s,
      'Settings',
      v.settingsPage({
        ...values,
        users: listUsers(db),
        backupDir: config.backupDir,
        backupKeep: config.backupKeep,
        csrf: s.csrf,
        errors,
        messages: msgs,
        fmt,
        payments: shop.payments.name,
        smtp: !!config.smtpUrl,
      }),
      status,
    );

  router.get(
    '/admin/settings',
    guard((ctx, s) => {
      const freeFrom = Number(db.setting('free_shipping_from')) || 0;
      return settingsRender(
        s,
        {
          shippingFee: fmt.moneyInput(Number(db.setting('shipping_fee')) || 0),
          freeFrom: freeFrom ? fmt.moneyInput(freeFrom) : '',
          infoText: db.setting('info_text'),
        },
        {},
        messages(ctx),
      );
    }),
  );

  router.post(
    '/admin/settings',
    guard(async (ctx, s) => {
      const form = await ctx.form();
      const values = {
        shippingFee: field(form, 'shipping_fee', 20),
        freeFrom: field(form, 'free_from', 20),
        infoText: (form.get('info_text') ?? '').trim().slice(0, 20000),
      };
      const errors: Record<string, string> = {};
      const fee = fmt.parseMoney(values.shippingFee || '0');
      const free = values.freeFrom ? fmt.parseMoney(values.freeFrom) : 0;
      if (fee === null) errors.shipping_fee = 'Write an amount, like 4.90. Write 0 for free shipping.';
      if (free === null) errors.free_from = 'Write an amount, like 50, or leave it empty.';
      if (Object.keys(errors).length) return settingsRender(s, values, errors, [], 400);
      db.tx(() => {
        db.setSetting('shipping_fee', String(fee));
        db.setSetting('free_shipping_from', String(free));
        db.setSetting('info_text', values.infoText);
      });
      return redirect('/admin/settings?n=saved');
    }),
  );

  router.get(
    '/admin/backup',
    guard(() => ({
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Disposition': `attachment; filename="${backupName()}"`,
      },
      body: backupBytes(db),
    })),
  );
}
