import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { hashPassword, LoginLimiter, verifyPassword } from '../src/auth.ts';
import { dailyBackup } from '../src/backup.ts';
import { parseBasket, serializeBasket } from '../src/basket.ts';
import { imageType } from '../src/catalog.ts';
import { ConfigError, loadConfig } from '../src/config.ts';
import { Db } from '../src/db.ts';
import { makeFormatter, slugify } from '../src/format.ts';
import { html, paragraphs, raw } from '../src/html.ts';
import { stripeForm, verifyStripeSignature } from '../src/payments.ts';

describe('html', () => {
  it('escapes values and keeps nested html', () => {
    const name = '<script>alert("x")</script>';
    assert.equal(String(html`<p>${name}</p>`), '<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>');
    assert.equal(String(html`<div>${html`<b>${'a&b'}</b>`}${raw('<i>ok</i>')}</div>`), '<div><b>a&amp;b</b><i>ok</i></div>');
    assert.equal(String(html`${[1, 2].map((n) => html`<li>${n}</li>`)}${null}${false}`), '<li>1</li><li>2</li>');
  });

  it('turns blank-line text into paragraphs', () => {
    assert.equal(String(paragraphs('One\n\nTwo <b>\n\n\n')), '<p>One</p><p>Two &lt;b&gt;</p>');
  });
});

describe('format', () => {
  const fmt = makeFormatter({ currency: 'EUR', locale: 'en-IE', country: 'IE', timeZone: 'UTC' });

  it('formats and parses money in cents', () => {
    assert.equal(fmt.money(1190), '€11.90');
    assert.equal(fmt.parseMoney('11.9'), 1190);
    assert.equal(fmt.parseMoney('11,90'), 1190);
    assert.equal(fmt.parseMoney(' 7 '), 700);
    assert.equal(fmt.parseMoney('0.1'), 10);
    assert.equal(fmt.parseMoney('1.999'), null);
    assert.equal(fmt.parseMoney('-1'), null);
    assert.equal(fmt.parseMoney('abc'), null);
    assert.equal(fmt.moneyInput(1190), '11.90');
    assert.equal(fmt.currencySymbol, '€');
    assert.equal(fmt.countryName, 'Ireland');
  });

  it('handles a currency without cents', () => {
    const jpy = makeFormatter({ currency: 'JPY', locale: 'ja-JP', country: 'JP', timeZone: 'UTC' });
    assert.equal(jpy.digits, 0);
    assert.equal(jpy.parseMoney('1200'), 1200);
    assert.equal(jpy.parseMoney('12.5'), null);
  });

  it('makes slugs', () => {
    assert.equal(slugify('Tie Guan Yin (Oolong)'), 'tie-guan-yin-oolong');
    assert.equal(slugify('Čaj zelený'), 'caj-zeleny');
    assert.equal(slugify('!!!'), 'item');
  });
});

describe('basket cookie', () => {
  it('parses only good parts and caps quantities', () => {
    const b = parseBasket('3:2,x:1,4:0,5:500,6:1');
    assert.deepEqual([...b], [[3, 2], [5, 99], [6, 1]]);
    assert.equal(serializeBasket(b), '3:2,5:99,6:1');
    assert.equal(parseBasket(undefined).size, 0);
  });
});

describe('config', () => {
  it('refuses fake payments and plain http in production', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'production' }), (err: unknown) => {
      assert.ok(err instanceof ConfigError);
      assert.match(err.message, /STRIPE_SECRET_KEY/);
      assert.match(err.message, /https/);
      assert.match(err.message, /SMTP_URL/);
      return true;
    });
  });

  it('accepts a full production setup', () => {
    const c = loadConfig({
      NODE_ENV: 'production',
      BASE_URL: 'https://shop.example/',
      STRIPE_SECRET_KEY: 'sk_test_x',
      STRIPE_WEBHOOK_SECRET: 'whsec_x',
      SMTP_URL: 'smtp://u:p@mail.example:587',
      SHOP_EMAIL: 'orders@shop.example',
    });
    assert.equal(c.payments, 'stripe');
    assert.equal(c.baseUrl, 'https://shop.example');
  });
});

describe('stripe', () => {
  const secret = 'whsec_test';
  const payload = Buffer.from('{"id":"evt_1"}');
  const sign = (t: number, body = payload, key = secret) =>
    `t=${t},v1=${crypto.createHmac('sha256', key).update(`${t}.`).update(body).digest('hex')}`;

  it('accepts a good signature', () => {
    const t = 1_700_000_000;
    assert.equal(verifyStripeSignature(payload, sign(t), secret, t + 10), true);
  });

  it('rejects a wrong key, a changed body, an old timestamp, or no header', () => {
    const t = 1_700_000_000;
    assert.equal(verifyStripeSignature(payload, sign(t, payload, 'whsec_other'), secret, t), false);
    assert.equal(verifyStripeSignature(Buffer.from('{"id":"evt_2"}'), sign(t), secret, t), false);
    assert.equal(verifyStripeSignature(payload, sign(t), secret, t + 301), false);
    assert.equal(verifyStripeSignature(payload, undefined, secret, t), false);
    assert.equal(verifyStripeSignature(payload, sign(t), '', t), false);
  });

  it('encodes nested form fields the way Stripe wants', () => {
    const f = stripeForm({ mode: 'payment', line_items: { 0: { quantity: 2, price_data: { currency: 'eur' } } }, skip: undefined });
    assert.equal(decodeURIComponent(f.toString()), 'mode=payment&line_items[0][quantity]=2&line_items[0][price_data][currency]=eur');
  });
});

describe('auth', () => {
  it('hashes and checks passwords', async () => {
    const h = await hashPassword('a long password');
    assert.match(h, /^scrypt\$/);
    assert.equal(await verifyPassword('a long password', h), true);
    assert.equal(await verifyPassword('wrong password', h), false);
  });

  it('blocks after too many failures', () => {
    const l = new LoginLimiter(3, 60_000);
    for (let i = 0; i < 3; i++) l.fail('ip:1');
    assert.equal(l.blocked('ip:1'), true);
    assert.equal(l.blocked('ip:2'), false);
    l.reset('ip:1');
    assert.equal(l.blocked('ip:1'), false);
  });
});

describe('photos', () => {
  it('knows JPEG, PNG and WebP by their first bytes', () => {
    assert.equal(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg');
    assert.equal(imageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'image/png');
    assert.equal(imageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
    assert.equal(imageType(Buffer.from('<svg xmlns=...')), null);
  });
});

describe('backup', () => {
  it('writes one copy a day and keeps only the newest ones', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-backup-'));
    const db = new Db(':memory:');
    try {
      for (let day = 1; day <= 4; day++) dailyBackup(db, dir, 2, new Date(`2026-11-0${day}T12:00:00Z`));
      assert.equal(dailyBackup(db, dir, 2, new Date('2026-11-04T18:00:00Z')), null, 'second call on the same day does nothing');
      assert.deepEqual(fs.readdirSync(dir).sort(), ['kettlebird-2026-11-03.sqlite', 'kettlebird-2026-11-04.sqlite']);
      const copy = new Db(path.join(dir, 'kettlebird-2026-11-04.sqlite'));
      assert.equal(copy.get<{ n: number }>('SELECT COUNT(*) AS n FROM categories')!.n, 6);
      copy.close();
    } finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
