import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { addProduct, allProducts, type NewProduct } from '../src/products.ts';
import { MAX_PHOTO } from '../src/product-form.ts';
import { t } from '../src/texts.ts';
import { cards, csrfOf, owner, serve, Visitor } from './helpers.ts';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const webp = new Uint8Array([...Buffer.from('RIFF'), 20, 0, 0, 0, ...Buffer.from('WEBPVP8 '), 1, 2, 3, 4]);
const gif = new Uint8Array([...Buffer.from('GIF89a'), 1, 0, 1, 0]);
const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

const fields = { name: 'Tie Guan Yin', kind: 'teaware', description: 'Květinový oolong.', price: '360', stock: '15' };

function tea(over: Partial<NewProduct> = {}): NewProduct {
  return { name: 'Sencha', kind: 'teaware', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

/** A product form as the browser sends it: the fields, and a file in `photo` (an empty one if none is picked). */
function productForm(csrf: string, file?: { bytes: Uint8Array; name: string; type: string }, over: Record<string, string> = {}) {
  const form = new FormData();
  form.set('csrf', csrf);
  for (const [name, value] of Object.entries({ ...fields, ...over })) form.set(name, value);
  if (file) form.set('photo', new Blob([new Uint8Array(file.bytes)], { type: file.type }), file.name);
  else form.set('photo', new Blob([], { type: 'application/octet-stream' }), '');
  return form;
}

async function setup() {
  const db = openDb(':memory:');
  const server = await serve(db);
  const admin = await owner(db, server.url);
  const csrf = csrfOf(await admin.page('/admin'));
  return { db, admin, csrf, ...server };
}

function storedPhoto(db: ReturnType<typeof openDb>, id: number) {
  const row = db.prepare('SELECT photo, photo_type FROM products WHERE id = ?').get(id);
  return { bytes: row?.photo ? new Uint8Array(row.photo as Uint8Array) : null, type: row?.photo_type ?? null };
}

/** The photo URL of a product card on the store page. */
function photoUrl(html: string, name: string): string | undefined {
  return cards(html).get(name)?.match(/<img src="([^"]+)"/)?.[1];
}

test('the product form sends files, and asks for JPEG, PNG or WebP', async () => {
  const { admin, close } = await setup();
  try {
    const form = await admin.page('/admin/products/new');
    assert.match(form, /<form class="admin" method="post" action="\/admin\/products" enctype="multipart\/form-data">/);
    assert.match(form, /<input type="file"[^>]*name="photo"[^>]*accept="image\/jpeg,image\/png,image\/webp"/);
  } finally {
    await close();
  }
});

test('an owner uploads a photo with a new product: the data file keeps it, and the store shows it at once', async () => {
  const { db, admin, csrf, url, close } = await setup();
  try {
    const res = await admin.postMultipart('/admin/products', productForm(csrf, { bytes: png, name: 'caj.png', type: 'image/png' }));
    assert.equal(res.status, 303);
    const [product] = allProducts(db);
    assert.ok(product);
    assert.deepEqual(storedPhoto(db, product.id), { bytes: png, type: 'image/png' });

    const src = photoUrl(await new Visitor(url).page('/'), 'Tie Guan Yin');
    assert.ok(src?.startsWith(`/photos/${product.id}`));
    const photo = await fetch(`${url}${src}`);
    assert.equal(photo.headers.get('content-type'), 'image/png');
    assert.deepEqual(new Uint8Array(await photo.arrayBuffer()), png);
  } finally {
    await close();
  }
});

test('an owner replaces the photo later, the store shows the new one at once, and no file keeps the photo', async () => {
  const { db, admin, csrf, url, close } = await setup();
  try {
    const id = addProduct(db, tea({ photo: { bytes: png, type: 'image/png' } }));
    const before = photoUrl(await new Visitor(url).page('/'), 'Sencha');

    const res = await admin.postMultipart(
      `/admin/products/${id}`,
      productForm(csrf, { bytes: jpeg, name: 'novy.jpg', type: 'image/jpeg' }, { name: 'Sencha' }),
    );
    assert.equal(res.status, 303);
    assert.deepEqual(storedPhoto(db, id), { bytes: jpeg, type: 'image/jpeg' });

    const after = photoUrl(await new Visitor(url).page('/'), 'Sencha');
    assert.notEqual(after, before, 'a new URL, so no browser shows the old photo from its cache');
    const photo = await fetch(`${url}${after}`);
    assert.equal(photo.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(new Uint8Array(await photo.arrayBuffer()), jpeg);

    const keep = await admin.postMultipart(`/admin/products/${id}`, productForm(csrf, undefined, { name: 'Sencha', price: '330' }));
    assert.equal(keep.status, 303);
    assert.deepEqual(storedPhoto(db, id), { bytes: jpeg, type: 'image/jpeg' });
    assert.equal(allProducts(db)[0]?.price, 330);

    const webpRes = await admin.postMultipart(
      `/admin/products/${id}`,
      productForm(csrf, { bytes: webp, name: 'f.webp', type: 'image/webp' }, { name: 'Sencha' }),
    );
    assert.equal(webpRes.status, 303);
    assert.deepEqual(storedPhoto(db, id), { bytes: webp, type: 'image/webp' });
  } finally {
    await close();
  }
});

test('a file that is not JPEG, PNG or WebP shows a message and saves nothing', async () => {
  const { db, admin, csrf, close } = await setup();
  try {
    const id = addProduct(db, tea({ photo: { bytes: png, type: 'image/png' } }));
    const before = allProducts(db);
    const files = [
      { bytes: gif, name: 'a.gif', type: 'image/gif' },
      { bytes: svg, name: 'a.svg', type: 'image/svg+xml' },
      { bytes: svg, name: 'fake.png', type: 'image/png' },
      { bytes: new TextEncoder().encode('just text'), name: 'a.jpg', type: 'image/jpeg' },
    ];
    for (const file of files) {
      for (const path of ['/admin/products', `/admin/products/${id}`]) {
        const res = await admin.postMultipart(path, productForm(csrf, file, { name: 'Změněný název' }));
        assert.equal(res.status, 422, `${path} ${file.name}`);
        const html = await res.text();
        assert.ok(html.includes(t.admin.errors.photoWrongType), `${path} ${file.name}`);
        assert.match(html, /value="Změněný název"/, 'the form keeps what was typed');
      }
    }
    assert.deepEqual(allProducts(db), before);
    assert.deepEqual(storedPhoto(db, id), { bytes: png, type: 'image/png' });
  } finally {
    await close();
  }
});

test('a photo over 5 MB shows a message and saves nothing', async () => {
  const { db, admin, csrf, close } = await setup();
  try {
    const id = addProduct(db, tea({ photo: { bytes: png, type: 'image/png' } }));
    const before = allProducts(db);
    assert.equal(MAX_PHOTO, 5 * 1024 * 1024);

    const big = new Uint8Array(MAX_PHOTO + 1);
    big.set(png);
    const res = await admin.postMultipart(`/admin/products/${id}`, productForm(csrf, { bytes: big, name: 'big.png', type: 'image/png' }));
    assert.equal(res.status, 422);
    assert.ok((await res.text()).includes(t.admin.errors.photoTooLarge));

    const huge = new Uint8Array(30 * 1024 * 1024);
    huge.set(png);
    const hugeRes = await admin.postMultipart('/admin/products', productForm(csrf, { bytes: huge, name: 'huge.png', type: 'image/png' }));
    assert.equal(hugeRes.status, 413);
    assert.ok((await hugeRes.text()).includes(t.admin.errors.photoTooLarge));

    const exact = new Uint8Array(MAX_PHOTO);
    exact.set(png);
    const ok = await admin.postMultipart(`/admin/products/${id}`, productForm(csrf, { bytes: exact, name: 'ok.png', type: 'image/png' }));
    assert.equal(ok.status, 303, 'exactly 5 MB is fine');
    assert.equal(allProducts(db).length, before.length);
  } finally {
    await close();
  }
});

test('a multipart form with no CSRF token saves nothing', async () => {
  const { db, admin, close } = await setup();
  try {
    const res = await admin.postMultipart('/admin/products', productForm('wrong', { bytes: png, name: 'a.png', type: 'image/png' }));
    assert.equal(res.status, 403);
    assert.equal(allProducts(db).length, 0);
  } finally {
    await close();
  }
});
