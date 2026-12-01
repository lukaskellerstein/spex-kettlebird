import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  categoryGroup,
  detectImageType,
  getProduct,
  isCategory,
  listProducts,
  saveProduct,
  sizeSlots,
  type Category,
  type ProductInput,
  type ProductWithVariants,
} from '../catalog.ts';
import { backupTo } from '../db.ts';
import { czkInputValue, parseCzk } from '../format.ts';
import { html } from '../http/html.ts';
import {
  HttpError,
  formFile,
  formString,
  htmlReply,
  redirect,
  type Ctx,
  type Handler,
  type Reply,
  type Route,
} from '../http/router.ts';
import { ORDER_STATUSES, countOrdersByStatus, getOrder, getOrderItems, listOrders, markShipped, type OrderStatus } from '../orders.ts';
import { sendShippedEmail, type Services } from '../services.ts';
import type { AdminChrome } from '../views/layout.ts';
import {
  LoginThrottle,
  MIN_PASSWORD_LENGTH,
  SESSION_COOKIE,
  SESSION_DAYS,
  adminCount,
  adminForSession,
  createOwners,
  createSession,
  csrfToken,
  deleteSession,
  dummyPasswordHash,
  findAdminByEmail,
  getAdminHash,
  hashPassword,
  safeEqual,
  setPasswordHash,
  verifyPassword,
  type Admin,
} from './auth.ts';
import { getSeller, missingSellerFacts, parseSellerForm, saveSeller, sellerFormValues, type SellerForm } from '../seller.ts';
import { getWithdrawal, markWithdrawalHandled, openWithdrawals, withdrawalsForOrder } from '../withdrawals.ts';
import {
  accountPage,
  chooseCategoryPage,
  loginPage,
  orderDetailPage,
  ordersPage,
  productFormPage,
  productsPage,
  sellerPage,
  setupPage,
  slotKey,
  type ProductDraft,
  type SetupValues,
  type VariantDraft,
} from './views.ts';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PRODUCT_FORM_MAX_BODY = MAX_PHOTO_BYTES + 512 * 1024;
const MAX_STOCK = 100_000;

type AdminCtx = Ctx & { admin: Admin; sessionToken: string; chrome: AdminChrome };

const MESSAGES: Record<string, string> = {
  ulozeno: 'Uloženo.',
  odeslano: 'Objednávka je označená jako odeslaná. Zákazník dostal e-mail.',
  heslo: 'Heslo je změněné. Ostatní přihlášení tohoto účtu jsme odhlásili.',
  vyrizeno: 'Odstoupení je označené jako vyřízené.',
};

/** Only paths inside the back office, so the login cannot send anyone to another site. */
function safeNext(next: string | null): string {
  return next && /^\/admin(\/[\w\-/?=&%.]*)?$/.test(next) && !next.startsWith('//') ? next : '/admin/orders';
}

export function adminRoutes(s: Services, setup: { code: string | null }): Route[] {
  const db = s.db;
  const throttle = new LoginThrottle();
  const publicChrome: AdminChrome = { shopName: s.config.shopName, adminName: null, csrf: null };
  const message = (ctx: Ctx) => MESSAGES[ctx.url.searchParams.get('zprava') ?? ''] ?? null;

  /** Lets in a signed-in owner only. Every POST must carry the CSRF value of the session. */
  const guard =
    (handler: (ctx: AdminCtx) => Reply | Promise<Reply>): Handler =>
    async (ctx) => {
      if (adminCount(db) === 0) return redirect('/admin/setup');
      const token = ctx.cookies[SESSION_COOKIE];
      const admin = token ? adminForSession(db, token) : null;
      if (!token || !admin) {
        const next = ctx.method === 'GET' ? `?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}` : '';
        return redirect(`/admin/login${next}`);
      }
      const csrf = csrfToken(token);
      if (ctx.method === 'POST' && !safeEqual(formString(await ctx.body(), '_csrf'), csrf)) {
        throw new HttpError(403, 'Formulář vypršel. Vraťte se, obnovte stránku a zkuste to znovu.');
      }
      const sellerMissing = missingSellerFacts(getSeller(db));
      return handler({
        ...ctx,
        admin,
        sessionToken: token,
        chrome: { shopName: s.config.shopName, adminName: admin.name, csrf, sellerMissing },
      });
    };

  const intParam = (value: string): number => {
    if (!/^\d{1,9}$/.test(value)) throw new HttpError(404, 'Stránka nenalezena.');
    return Number(value);
  };

  return [
    { method: 'GET', path: '/admin', handler: () => redirect('/admin/orders') },

    // -- First setup ---------------------------------------------------------
    {
      method: 'GET',
      path: '/admin/setup',
      handler: () => {
        if (adminCount(db) > 0) return redirect('/admin/login');
        return htmlReply(setupPage({ name1: '', email1: '', name2: '', email2: '' }, [], publicChrome));
      },
    },
    {
      method: 'POST',
      path: '/admin/setup',
      handler: async (ctx) => {
        if (adminCount(db) > 0) return redirect('/admin/login');
        const form = await ctx.body();
        const values: SetupValues = {
          name1: formString(form, 'name1'),
          email1: formString(form, 'email1').toLowerCase(),
          name2: formString(form, 'name2'),
          email2: formString(form, 'email2').toLowerCase(),
        };
        const errors: string[] = [];
        const code = formString(form, 'code').toUpperCase();
        if (!setup.code || !safeEqual(code, setup.code)) errors.push('Kód pro první nastavení nesouhlasí. Najdete ho v terminálu, kde běží program.');
        for (const n of [1, 2] as const) {
          const name = n === 1 ? values.name1 : values.name2;
          const email = n === 1 ? values.email1 : values.email2;
          const password = form.get(`password${n}`);
          const again = form.get(`password${n}b`);
          if (!name) errors.push(`${n}. majitel: vyplňte jméno.`);
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push(`${n}. majitel: zadejte platný e-mail.`);
          if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
            errors.push(`${n}. majitel: heslo musí mít aspoň ${MIN_PASSWORD_LENGTH} znaků.`);
          } else if (password !== again) {
            errors.push(`${n}. majitel: hesla se neshodují.`);
          }
        }
        if (values.email1 && values.email1 === values.email2) errors.push('Každý majitel potřebuje jiný e-mail.');
        if (errors.length) return htmlReply(setupPage(values, errors, publicChrome), 422);

        const owners = [
          { name: values.name1, email: values.email1, passwordHash: await hashPassword(form.get('password1') as string) },
          { name: values.name2, email: values.email2, passwordHash: await hashPassword(form.get('password2') as string) },
        ];
        if (!createOwners(db, owners)) return redirect('/admin/login');
        setup.code = null;
        console.log('First setup is done: two owner accounts exist.');
        return redirect('/admin/login?hotovo=1');
      },
    },

    // -- Sign in / out ---------------------------------------------------------
    {
      method: 'GET',
      path: '/admin/login',
      handler: (ctx) => {
        if (adminCount(db) === 0) return redirect('/admin/setup');
        const done = ctx.url.searchParams.get('hotovo') === '1';
        const msg = done ? html`Účty jsou založené. Teď se přihlaste.` : null;
        return htmlReply(loginPage('', safeNext(ctx.url.searchParams.get('next')), msg, null, publicChrome));
      },
    },
    {
      method: 'POST',
      path: '/admin/login',
      handler: async (ctx) => {
        const form = await ctx.body();
        const email = formString(form, 'email').toLowerCase();
        const password = form.get('password');
        const next = safeNext(formString(form, 'next'));
        const key = `${ctx.ip}|${email}`;
        const fail = (error: string) => htmlReply(loginPage(email, next, null, error, publicChrome), 401);

        if (throttle.isLocked(key)) return fail('Příliš mnoho chybných pokusů. Zkuste to znovu za 15 minut.');
        // Count the try before the slow password check, so parallel tries cannot slip past the limit.
        throttle.fail(key);
        const admin = findAdminByEmail(db, email);
        const ok =
          typeof password === 'string' &&
          (await verifyPassword(password, admin ? admin.passwordHash : await dummyPasswordHash())) &&
          admin !== null;
        if (!ok || !admin) return fail('E-mail nebo heslo nesouhlasí.');
        throttle.succeed(key);
        const token = createSession(db, admin.id);
        ctx.setCookie(SESSION_COOKIE, token, { path: '/admin', sameSite: 'Strict', maxAgeSeconds: SESSION_DAYS * 24 * 3600 });
        return redirect(next);
      },
    },
    {
      method: 'POST',
      path: '/admin/logout',
      handler: guard((ctx) => {
        deleteSession(db, ctx.sessionToken);
        ctx.clearCookie(SESSION_COOKIE, '/admin');
        return redirect('/admin/login');
      }),
    },

    // -- Orders ----------------------------------------------------------------
    {
      method: 'GET',
      path: '/admin/orders',
      handler: guard((ctx) => {
        const raw = ctx.url.searchParams.get('stav') ?? 'paid';
        const status = (ORDER_STATUSES as string[]).includes(raw) ? (raw as OrderStatus) : null;
        return htmlReply(
          ordersPage(listOrders(db, status), countOrdersByStatus(db), status, openWithdrawals(db), ctx.chrome),
        );
      }),
    },
    {
      method: 'GET',
      path: '/admin/orders/:id',
      handler: guard((ctx) => {
        const order = getOrder(db, intParam(ctx.params.id!));
        if (!order) throw new HttpError(404, 'Objednávka nenalezena.');
        return htmlReply(
          orderDetailPage(order, getOrderItems(db, order.id), withdrawalsForOrder(db, order.id), message(ctx), ctx.chrome),
        );
      }),
    },
    {
      method: 'POST',
      path: '/admin/orders/:id/ship',
      handler: guard(async (ctx) => {
        const id = intParam(ctx.params.id!);
        if (!getOrder(db, id)) throw new HttpError(404, 'Objednávka nenalezena.');
        if (markShipped(db, id, ctx.admin.id)) {
          await sendShippedEmail(s, id);
          return redirect(`/admin/orders/${id}?zprava=odeslano`);
        }
        return redirect(`/admin/orders/${id}`);
      }),
    },

    {
      method: 'POST',
      path: '/admin/withdrawals/:id/handled',
      handler: guard((ctx) => {
        const w = getWithdrawal(db, intParam(ctx.params.id!));
        if (!w) throw new HttpError(404, 'Odstoupení nenalezeno.');
        const changed = markWithdrawalHandled(db, w.id, ctx.admin.id);
        return redirect(`/admin/orders/${w.orderId}${changed ? '?zprava=vyrizeno' : ''}`);
      }),
    },

    // -- Seller details ----------------------------------------------------------
    {
      method: 'GET',
      path: '/admin/settings',
      handler: guard((ctx) => htmlReply(sellerPage(sellerFormValues(getSeller(db)), [], message(ctx), ctx.chrome))),
    },
    {
      method: 'POST',
      path: '/admin/settings',
      handler: guard(async (ctx) => {
        const form = await ctx.body();
        const values: SellerForm = {
          name: formString(form, 'name'),
          ico: formString(form, 'ico'),
          vatPayer: formString(form, 'vat_payer'),
          dic: formString(form, 'dic'),
          address: formString(form, 'address'),
          register: formString(form, 'register'),
          phone: formString(form, 'phone'),
          returnAddress: formString(form, 'return_address'),
          deliveryDays: formString(form, 'delivery_days'),
        };
        const { seller, errors } = parseSellerForm(values);
        if (errors.length) return htmlReply(sellerPage(values, errors, null, ctx.chrome), 422);
        saveSeller(db, seller);
        return redirect('/admin/settings?zprava=ulozeno');
      }),
    },

    // -- Products --------------------------------------------------------------
    {
      method: 'GET',
      path: '/admin/products',
      handler: guard((ctx) =>
        htmlReply(productsPage(listProducts(db, { includeHidden: true }), message(ctx), ctx.chrome)),
      ),
    },
    {
      method: 'GET',
      path: '/admin/products/new',
      handler: guard((ctx) => {
        const category = ctx.url.searchParams.get('category') ?? '';
        if (!isCategory(category)) return htmlReply(chooseCategoryPage(ctx.chrome));
        return htmlReply(productFormPage(newDraft(category), null, null, [], ctx.chrome));
      }),
    },
    {
      method: 'POST',
      path: '/admin/products/new',
      maxBody: PRODUCT_FORM_MAX_BODY,
      handler: guard(async (ctx) => {
        const started = ctx.url.searchParams.get('category') ?? '';
        if (!isCategory(started)) throw new HttpError(400, 'Neznámý druh zboží.');
        // The form lets the owner switch to another kind in the same group (green → oolong).
        const form = await ctx.body();
        const chosen = formString(form, 'category');
        const category = isCategory(chosen) && categoryGroup(chosen) === categoryGroup(started) ? chosen : started;
        const { draft, input, errors } = await readProductForm(form, category, null);
        if (errors.length || !input) return htmlReply(productFormPage(draft, null, null, errors, ctx.chrome), 422);
        saveProduct(db, input, null);
        return redirect('/admin/products?zprava=ulozeno');
      }),
    },
    {
      method: 'GET',
      path: '/admin/products/:id',
      handler: guard((ctx) => {
        const product = getProduct(db, intParam(ctx.params.id!));
        if (!product) throw new HttpError(404, 'Zboží nenalezeno.');
        return htmlReply(productFormPage(draftFrom(product), product.id, product.photoId, [], ctx.chrome));
      }),
    },
    {
      method: 'POST',
      path: '/admin/products/:id',
      maxBody: PRODUCT_FORM_MAX_BODY,
      handler: guard(async (ctx) => {
        const product = getProduct(db, intParam(ctx.params.id!));
        if (!product) throw new HttpError(404, 'Zboží nenalezeno.');
        const form = await ctx.body();
        const category = formString(form, 'category');
        if (!isCategory(category) || categoryGroup(category) !== categoryGroup(product.category)) {
          throw new HttpError(400, 'Druh zboží nelze změnit na tento.');
        }
        const { draft, input, errors } = await readProductForm(form, category, product);
        if (errors.length || !input) {
          return htmlReply(productFormPage(draft, product.id, product.photoId, errors, ctx.chrome), 422);
        }
        saveProduct(db, input, product.id);
        return redirect('/admin/products?zprava=ulozeno');
      }),
    },

    // -- Account and backup ------------------------------------------------------
    {
      method: 'GET',
      path: '/admin/account',
      handler: guard((ctx) => htmlReply(accountPage(message(ctx), [], ctx.chrome))),
    },
    {
      method: 'POST',
      path: '/admin/account/password',
      handler: guard(async (ctx) => {
        const form = await ctx.body();
        const current = form.get('current');
        const password = form.get('password');
        const again = form.get('password2');
        const errors: string[] = [];
        if (typeof current !== 'string' || !(await verifyPassword(current, getAdminHash(db, ctx.admin.id)))) {
          errors.push('Současné heslo nesouhlasí.');
        }
        if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
          errors.push(`Nové heslo musí mít aspoň ${MIN_PASSWORD_LENGTH} znaků.`);
        } else if (password !== again) {
          errors.push('Nová hesla se neshodují.');
        }
        if (errors.length) return htmlReply(accountPage(null, errors, ctx.chrome), 422);
        setPasswordHash(db, ctx.admin.id, await hashPassword(password as string), ctx.sessionToken);
        return redirect('/admin/account?zprava=heslo');
      }),
    },
    {
      method: 'GET',
      path: '/admin/backup',
      handler: guard((): Reply => {
        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
        const tmp = path.join(s.config.dataDir, `.backup-${crypto.randomBytes(6).toString('hex')}.db`);
        try {
          backupTo(db, tmp);
          const data = fs.readFileSync(tmp);
          return {
            status: 200,
            headers: {
              'Content-Type': 'application/vnd.sqlite3',
              'Content-Disposition': `attachment; filename="kettlebird-${stamp}.db"`,
            },
            body: data,
          };
        } finally {
          fs.rmSync(tmp, { force: true });
        }
      }),
    },
  ];
}

// ---------------------------------------------------------------------------
// Product form <-> data

function newDraft(category: Category): ProductDraft {
  return {
    category,
    name: '',
    description: '',
    visible: true,
    variants: sizeSlots(category).map((sizeGrams) => ({ sizeGrams, active: true, price: '', stock: '0', stockShown: '' })),
  };
}

function draftFrom(p: ProductWithVariants): ProductDraft {
  return {
    category: p.category,
    name: p.name,
    description: p.description,
    visible: p.visible,
    variants: sizeSlots(p.category).map((sizeGrams): VariantDraft => {
      const v = p.variants.find((x) => x.sizeGrams === sizeGrams);
      return v
        ? { sizeGrams, active: v.active, price: czkInputValue(v.price), stock: String(v.stock), stockShown: String(v.stock) }
        : { sizeGrams, active: false, price: '', stock: '0', stockShown: '' };
    }),
  };
}

async function readProductForm(
  form: FormData,
  category: Category,
  existing: ProductWithVariants | null,
): Promise<{ draft: ProductDraft; input: ProductInput | null; errors: string[] }> {
  const errors: string[] = [];
  const isTea = categoryGroup(category) === 'tea';
  const draft: ProductDraft = {
    category,
    name: formString(form, 'name'),
    description: formString(form, 'description').replace(/\r\n/g, '\n'),
    visible: formString(form, 'visible') === '1',
    variants: sizeSlots(category).map((sizeGrams) => {
      const k = slotKey(sizeGrams);
      return {
        sizeGrams,
        active: isTea ? formString(form, `active_${k}`) === '1' : true,
        price: formString(form, `price_${k}`),
        stock: formString(form, `stock_${k}`),
        stockShown: formString(form, `stock_shown_${k}`),
      };
    }),
  };

  if (!draft.name) errors.push('Vyplňte název.');
  if (draft.name.length > 120) errors.push('Název je příliš dlouhý (nejvýš 120 znaků).');
  if (draft.description.length > 2000) errors.push('Popis je příliš dlouhý (nejvýš 2000 znaků).');

  const variants = draft.variants.map((v) => {
    const label = v.sizeGrams ? `${v.sizeGrams} g: ` : '';
    const old = existing?.variants.find((x) => x.sizeGrams === v.sizeGrams);
    let price = v.price ? parseCzk(v.price) : null;
    let stock = v.stock === '' ? null : /^\d+$/.test(v.stock) ? Number(v.stock) : NaN;
    if (v.active) {
      if (price === null || price <= 0) errors.push(`${label}zadejte cenu, například 129 nebo 129,50.`);
      if (stock === null || Number.isNaN(stock) || stock > MAX_STOCK) errors.push(`${label}zadejte počet kusů skladem (celé číslo).`);
    } else {
      // A size that is not on sale keeps its last values, so it is easy to turn on again.
      if (price === null) price = old?.price ?? 0;
      if (stock === null || Number.isNaN(stock) || stock > MAX_STOCK) stock = old?.stock ?? 0;
    }
    const shown = /^\d+$/.test(v.stockShown) ? Number(v.stockShown) : null;
    return { sizeGrams: v.sizeGrams, active: v.active, price: price ?? 0, stock: stock ?? 0, stockShown: shown };
  });
  if (isTea && !variants.some((v) => v.active)) errors.push('Zaškrtněte aspoň jednu velikost, kterou prodáváte.');

  let photo: ProductInput['photo'] = null;
  const file = formFile(form, 'photo');
  if (file) {
    if (file.size > MAX_PHOTO_BYTES) {
      errors.push('Fotka je větší než 5 MB. Zmenšete ji prosím.');
    } else {
      const data = new Uint8Array(await file.arrayBuffer());
      const mime = detectImageType(data);
      if (!mime) errors.push('Fotka musí být JPEG, PNG nebo WebP.');
      else photo = { mime, data };
    }
  }

  if (errors.length) return { draft, input: null, errors };
  return {
    draft,
    errors,
    input: {
      category,
      name: draft.name,
      description: draft.description,
      visible: draft.visible,
      variants,
      photo,
      removePhoto: !photo && formString(form, 'remove_photo') === '1',
    },
  };
}
