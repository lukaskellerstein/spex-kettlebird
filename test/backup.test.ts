import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { setAccount } from '../src/accounts.ts';
import { BACKUP_TEMP_PREFIX } from '../src/backup.ts';
import { MIGRATIONS, openDb } from '../src/db.ts';
import { addProduct, allProducts } from '../src/products.ts';
import { paidOrders } from '../src/orders.ts';
import { t } from '../src/texts.ts';
import { freshDataFile, owner, paidOrder, serve, signIn, startApp, Visitor } from './helpers.ts';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());

/** Downloads a backup, as the owner does with one click. */
async function download(visitor: Visitor): Promise<{ res: Response; bytes: Buffer }> {
  const res = await visitor.get('/admin/backup');
  return { res, bytes: Buffer.from(await res.arrayBuffer()) };
}

test('"Záloha" downloads a full copy of the data file, with the date in the file name', async () => {
  const db = openDb(freshDataFile());
  addProduct(db, { name: 'Sencha', kind: 'green', description: 'Svěží.', price: 320, stock: 5 });
  const number = paidOrder(db, { name: 'Petr Malý' });
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    assert.match(await visitor.page('/admin'), /<a href="\/admin\/backup">/);

    const { res, bytes } = await download(visitor);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/vnd.sqlite3');
    const name = res.headers.get('content-disposition')?.match(/^attachment; filename="([^"]+)"$/)?.[1] ?? '';
    assert.match(name, new RegExp(`^kettlebird-${today}-\\d{4}\\.sqlite$`));
    assert.equal(Number(res.headers.get('content-length')), bytes.length);
    assert.equal(bytes.subarray(0, 16).toString('latin1'), 'SQLite format 3\0');

    // The copy opens as a working data file, with the same data.
    const copyFile = freshDataFile();
    mkdirSync(dirname(copyFile), { recursive: true });
    writeFileSync(copyFile, bytes, { flag: 'wx' });
    const copy = openDb(copyFile);
    try {
      assert.equal(copy.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
      assert.equal(copy.prepare('PRAGMA user_version').get()?.user_version, MIGRATIONS.length);
      assert.deepEqual(allProducts(copy), allProducts(db));
      assert.deepEqual(paidOrders(copy), paidOrders(db));
      assert.equal(paidOrders(copy)[0]?.number, number);
    } finally {
      copy.close();
    }
  } finally {
    await close();
    db.close();
  }
});

test('the backup leaves no temp file behind, and the store keeps working', async () => {
  const file = freshDataFile();
  const db = openDb(file);
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const before = readdirSync(dirname(file));
    const [one, two] = await Promise.all([download(visitor), download(visitor)]);
    assert.equal(one.res.status, 200);
    assert.equal(two.res.status, 200);
    assert.deepEqual(readdirSync(dirname(file)), before);
    assert.ok(!before.some((f) => f.startsWith(BACKUP_TEMP_PREFIX)));
    assert.equal((await visitor.get('/admin/orders')).status, 200);
  } finally {
    await close();
    db.close();
  }
});

test('the backup needs sign-in', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const res = await new Visitor(url).get('/admin/backup');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/sign-in');
    assert.doesNotMatch(res.headers.get('content-type') ?? '', /sqlite/);
  } finally {
    await close();
  }
});

test('a backup put in place of the data file gives back the same products and orders', async () => {
  const file = freshDataFile();
  const email = 'jana@kettlebird.cz';
  const password = 'Heslo-pro-testy-123';
  const setup = openDb(file);
  addProduct(setup, { name: 'Assam', kind: 'black', description: 'Sladový.', price: 240, stock: 30 });
  const number = paidOrder(setup, { name: 'Petr Malý' });
  await setAccount(setup, email, password);
  setup.close();

  // 1. The store runs, and the owner downloads a backup.
  const first = await startApp(file);
  let backup: Buffer;
  try {
    const visitor = new Visitor(first.url);
    assert.equal((await signIn(visitor, email, password)).status, 303);
    const { res, bytes } = await download(visitor);
    assert.equal(res.status, 200);
    backup = bytes;
  } finally {
    first.stop();
  }
  await new Promise((resolve) => setTimeout(resolve, 200));

  // 2. Later the data changes.
  const later = openDb(file);
  addProduct(later, { name: 'Po záloze', kind: 'green', description: '', price: 100, stock: 1 });
  later.close();

  // 3. Restore: put the backup in place of the data file, and start the store.
  writeFileSync(file, backup);
  assert.equal(existsSync(`${file}-journal`), false);
  const second = await startApp(file);
  try {
    const store = await (await fetch(`${second.url}/`)).text();
    assert.ok(store.includes('Assam'));
    assert.ok(store.includes('Sencha'));
    assert.ok(!store.includes('Po záloze'));

    const visitor = new Visitor(second.url);
    assert.equal((await signIn(visitor, email, password)).status, 303);
    const orders = await visitor.page('/admin/orders');
    assert.ok(orders.includes(number));
    assert.ok(orders.includes('Petr Malý'));
    assert.ok(orders.includes(t.price(739)));
  } finally {
    second.stop();
  }
});
