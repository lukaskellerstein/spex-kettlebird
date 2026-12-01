import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { outboxDir, repoRoot } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import { MAIL_FROM } from '../src/confirmation-mail.ts';
import type { Mailer } from '../src/mail.ts';
import { OutboxMailer } from '../src/outbox-mailer.ts';
import { addProduct, type NewProduct } from '../src/products.ts';
import { t } from '../src/texts.ts';
import {
  freshDataFile,
  freshOutbox,
  goodAddress,
  mailHeader,
  outboxMails,
  serve,
  startApp,
  Visitor,
} from './helpers.ts';

function item(over: Partial<NewProduct>): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

/** A visitor with 2 × Sencha and 1 × Assam, who starts a payment. Gives the fake page and the way back. */
async function startPayment(db: DatabaseSync, base: string) {
  const sencha = addProduct(db, item({}));
  const assam = addProduct(db, item({ kind: 'black', name: 'Assam', price: 240 }));
  const visitor = new Visitor(base);
  await visitor.post('/basket/update', { product: String(sencha), size: '100', quantity: '2' });
  await visitor.post('/basket/add', { product: String(assam), size: '100' });
  const payUrl = (await visitor.post('/checkout', goodAddress)).headers.get('location') ?? '';
  return { visitor, payUrl };
}

test('the outbox mailer writes each mail as one .eml file into the folder', async () => {
  const dir = freshOutbox();
  const mailer = new OutboxMailer(dir);
  await mailer.send({ from: MAIL_FROM, to: 'jana@example.cz', subject: 'Potvrzení objednávky', text: 'Dobrý den,\nděkujeme.' });
  await mailer.send({ from: MAIL_FROM, to: 'petr@example.cz', subject: 'Druhý', text: 'Ahoj' });

  const mails = outboxMails(dir);
  assert.equal(mails.length, 2);
  for (const m of mails) assert.match(m.file, /^[0-9TZ-]+-[A-Za-z0-9_-]+\.eml$/);
  const first = mails.find((m) => m.text.includes('jana@'))!.text;
  assert.equal(mailHeader(first, 'To'), 'jana@example.cz');
  assert.equal(mailHeader(first, 'From'), MAIL_FROM);
  assert.equal(mailHeader(first, 'Subject'), 'Potvrzení objednávky');
  assert.equal(mailHeader(first, 'Content-Type'), 'text/plain; charset=utf-8');
  assert.ok(mailHeader(first, 'Date'));
  assert.ok(mailHeader(first, 'Message-ID'));
  assert.ok(first.endsWith('\r\n\r\nDobrý den,\r\nděkujeme.\r\n'));
});

test('a header with a line break is refused', async () => {
  const dir = freshOutbox();
  const mailer = new OutboxMailer(dir);
  await assert.rejects(
    mailer.send({ from: MAIL_FROM, to: 'jana@example.cz\r\nBcc: x@example.cz', subject: 'x', text: 'x' }),
    /header/,
  );
  assert.deepEqual(outboxMails(dir), []);
});

test('the outbox folder is a setting, by default data/outbox', () => {
  assert.equal(outboxDir({ KETTLEBIRD_OUTBOX: '/srv/kettlebird/outbox' }), '/srv/kettlebird/outbox');
  assert.equal(outboxDir({}), `${repoRoot}/data/outbox`);
});

test('after a paid payment, one confirmation mail goes to the customer, in Czech', async (ctx) => {
  const db = openDb(':memory:');
  const app = await serve(db);
  ctx.after(app.close);
  const { visitor, payUrl } = await startPayment(db, app.url);
  assert.deepEqual(outboxMails(app.outbox), [], 'no mail before the payment');

  const back = (await visitor.post(payUrl, { action: 'pay' })).headers.get('location') ?? '';
  assert.equal((await visitor.get(back)).status, 200);

  const mails = outboxMails(app.outbox);
  assert.equal(mails.length, 1);
  const eml = mails[0]!.text;
  const number = String(db.prepare('SELECT number FROM orders').get()?.number);
  assert.equal(mailHeader(eml, 'To'), 'jana@example.cz');
  assert.equal(mailHeader(eml, 'Subject'), t.mail.subject(number));

  const body = eml.split('\r\n\r\n').slice(1).join('\r\n\r\n');
  assert.ok(body.includes(t.orderNumber(number)), 'order number');
  assert.ok(body.includes(t.mail.line(t.sizedName('Sencha', 100), 2, 320)), 'first item');
  assert.ok(body.includes(t.mail.line(t.sizedName('Assam', 100), 1, 240)), 'second item');
  assert.ok(body.includes(`${t.subtotal}: ${t.price(880)}`));
  assert.ok(body.includes(`${t.shipping}: ${t.price(99)}`), 'shipping charge');
  assert.ok(body.includes(`${t.mail.total}: ${t.price(979)}`), 'total');
  assert.ok(body.includes('Jana Nováková\r\nDlouhá 12\r\n110 00 Praha'), 'address');
  assert.ok(body.includes(t.mail.greeting), 'Czech text');
});

test('the same payment result twice gives one mail, and a cancelled payment gives none', async (ctx) => {
  const db = openDb(':memory:');
  const app = await serve(db);
  ctx.after(app.close);
  const { visitor, payUrl } = await startPayment(db, app.url);
  const back = (await visitor.post(payUrl, { action: 'pay' })).headers.get('location') ?? '';
  await visitor.get(back);
  await visitor.get(back);
  await visitor.post(payUrl, { action: 'pay' });
  assert.equal(outboxMails(app.outbox).length, 1);

  const otherDb = openDb(':memory:');
  const other = await serve(otherDb);
  ctx.after(other.close);
  const second = await startPayment(otherDb, other.url);
  const cancelled = (await second.visitor.post(second.payUrl, { action: 'cancel' })).headers.get('location') ?? '';
  await second.visitor.get(cancelled);
  assert.deepEqual(outboxMails(other.outbox), []);
});

test('when the mail cannot be written, the order stays paid and the person still sees the thanks', async (ctx) => {
  const db = openDb(':memory:');
  const broken: Mailer = {
    send: async () => {
      throw new Error('disk full');
    },
  };
  const app = await serve(db, { mailer: broken });
  ctx.after(app.close);
  const errors: unknown[] = [];
  const realError = console.error;
  console.error = (...args: unknown[]) => errors.push(args);
  ctx.after(() => {
    console.error = realError;
  });

  const { visitor, payUrl } = await startPayment(db, app.url);
  const back = (await visitor.post(payUrl, { action: 'pay' })).headers.get('location') ?? '';
  const res = await visitor.get(back);
  assert.equal(res.status, 200);
  assert.ok((await res.text()).includes(t.thanksTitle));
  assert.equal(db.prepare('SELECT status FROM orders').get()?.status, 'paid');
  assert.equal(errors.length, 1, 'the error is logged');
});

test('the store sends mail only through one interface, with no mail server and no network', () => {
  const dir = new URL('../src/', import.meta.url);
  const users = readdirSync(dir).filter((f) => readFileSync(new URL(f, dir), 'utf8').includes('outbox-mailer.ts'));
  assert.deepEqual(users, ['main.ts'], 'only the start file picks the mailer');
  for (const file of readdirSync(dir)) {
    const source = readFileSync(new URL(file, dir), 'utf8').replace(/^import type .*$/gm, '');
    assert.doesNotMatch(source, /node:(net|tls|dgram|dns|https)['"]|nodemailer|smtp/i, file);
  }
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [], 'no mail package');
});

test('npm start writes the confirmation mail into KETTLEBIRD_OUTBOX', async (ctx) => {
  const file = freshDataFile();
  const outbox = freshOutbox();
  const db = openDb(file);
  const sencha = addProduct(db, item({}));
  db.close();
  const app = await startApp(file, outbox);
  ctx.after(app.stop);

  const visitor = new Visitor(app.url);
  await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  const payUrl = (await visitor.post('/checkout', goodAddress)).headers.get('location') ?? '';
  const back = (await visitor.post(payUrl, { action: 'pay' })).headers.get('location') ?? '';
  assert.equal((await visitor.get(back)).status, 200);

  const mails = outboxMails(outbox);
  assert.equal(mails.length, 1);
  assert.equal(mailHeader(mails[0]!.text, 'To'), 'jana@example.cz');
});
