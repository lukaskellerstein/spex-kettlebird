import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectImageType } from '../src/catalog.ts';
import { czkInputValue, formatCzk, parseCzk } from '../src/format.ts';
import { escapeHtml, html, paragraphs } from '../src/http/html.ts';
import { encodeHeader } from '../src/mail/mailer.ts';
import { orderNumber } from '../src/orders.ts';
import { parseBasket, serializeBasket } from '../src/shop/basket.ts';
import { loadConfig } from '../src/config.ts';
import { docAsText, termsDoc } from '../src/legal.ts';
import { EMPTY_SELLER, missingSellerFacts, parseSellerForm, sellerFormValues, validIco } from '../src/seller.ts';
import { validateCustomer } from '../src/shop/routes.ts';
import { formatShipping, shippingFor, shippingRuleText } from '../src/shipping.ts';
import { TINY_PNG } from './helpers.ts';

const nbsp = (s: string) => s.replace(/[  ]/g, ' ');

describe('money', () => {
  it('formats whole and fractional koruna', () => {
    assert.equal(nbsp(formatCzk(9900)), '99 Kč');
    assert.equal(nbsp(formatCzk(129000)), '1 290 Kč');
    assert.equal(nbsp(formatCzk(12950)), '129,50 Kč');
    assert.equal(nbsp(formatCzk(0)), '0 Kč');
  });

  it('parses what owners type', () => {
    assert.equal(parseCzk('129'), 12900);
    assert.equal(parseCzk('129,5'), 12950);
    assert.equal(parseCzk('129.50'), 12950);
    assert.equal(parseCzk('1 290'), 129000);
    assert.equal(parseCzk('1 290 Kč'), 129000);
    assert.equal(parseCzk('-5'), null);
    assert.equal(parseCzk('12,345'), null);
    assert.equal(parseCzk('abc'), null);
    assert.equal(parseCzk(''), null);
  });

  it('round-trips the admin input value', () => {
    for (const v of [100, 12900, 12950, 12905]) assert.equal(parseCzk(czkInputValue(v)), v);
  });
});

describe('shipping', () => {
  const rule = loadConfig({}).shipping;

  it('is free only when the goods cost more than 1 000 Kč', () => {
    assert.equal(shippingFor(0, rule), 9900);
    assert.equal(shippingFor(100000, rule), 9900);
    assert.equal(shippingFor(100001, rule), 0);
    assert.equal(shippingFor(250000, rule), 0);
  });

  it('writes free shipping as a word', () => {
    assert.equal(formatShipping(0), 'zdarma');
    assert.equal(nbsp(formatShipping(9900)), '99 Kč');
    assert.equal(nbsp(shippingRuleText(rule)), 'Doprava stojí 99 Kč za objednávku. Při nákupu zboží nad 1 000 Kč je doprava zdarma.');
  });
});

describe('basket cookie', () => {
  it('reads valid pairs and drops junk', () => {
    const b = parseBasket('12x2.15x1.bad.7x0.9x500');
    assert.deepEqual([...b], [
      [12, 2],
      [15, 1],
      [9, 99],
    ]);
    assert.equal(serializeBasket(b), '12x2.15x1.9x99');
    assert.equal(parseBasket(undefined).size, 0);
  });
});

describe('checkout validation', () => {
  const good = { name: 'Jana Nováková', email: 'jana@example.cz', street: 'Dlouhá 12', city: 'Praha', postalCode: '11000' };

  it('accepts a Czech address and formats the PSČ', () => {
    const r = validateCustomer(good);
    assert.deepEqual(r.errors, []);
    assert.equal(r.postalCode, '110 00');
  });

  it('rejects bad input', () => {
    const r = validateCustomer({ name: '', email: 'nope', street: 'Dlouhá', city: '', postalCode: '1100' });
    assert.equal(r.errors.length, 5);
  });
});

describe('html', () => {
  it('escapes values but not nested templates', () => {
    const name = '<script>alert(1)</script>';
    assert.equal(html`<b>${name}</b>`.value, `<b>${escapeHtml(name)}</b>`);
    assert.equal(html`<i>${html`<b>x</b>`}</i>`.value, '<i><b>x</b></i>');
    assert.equal(html`${['a', '<']}`.value, 'a&lt;');
  });

  it('turns blank lines into paragraphs', () => {
    assert.equal(paragraphs('One\ntwo\n\nThree').value, '<p>One<br>two</p><p>Three</p>');
  });
});

describe('email header', () => {
  it('encodes Czech letters and keeps lines short', () => {
    const encoded = encodeHeader('Potvrzení objednávky KB-00001 – Kettlebird, děkujeme za nákup čaje');
    for (const line of encoded.split('\r\n')) assert.ok(line.length <= 76, line);
    const decoded = encoded
      .split('\r\n ')
      .map((w) => Buffer.from(/=\?UTF-8\?B\?(.*)\?=/.exec(w)![1]!, 'base64').toString('utf8'))
      .join('');
    assert.equal(decoded, 'Potvrzení objednávky KB-00001 – Kettlebird, děkujeme za nákup čaje');
    assert.equal(encodeHeader('Plain ASCII'), 'Plain ASCII');
  });
});

describe('misc', () => {
  it('numbers orders', () => {
    assert.equal(orderNumber(42), 'KB-00042');
  });

  it('accepts only real images', () => {
    assert.equal(detectImageType(TINY_PNG), 'image/png');
    assert.equal(detectImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0])), 'image/jpeg');
    assert.equal(detectImageType(new TextEncoder().encode('<svg onload=alert(1)>')), null);
  });
});

describe('seller and legal texts', () => {
  it('checks the IČO check digit', () => {
    assert.equal(validIco('00006947'), true); // remainder 4 → 7
    assert.equal(validIco('12345679'), true); // remainder 2 → 9
    assert.equal(validIco('12345678'), false);
    assert.equal(validIco('1234567'), false);
  });

  it('reads the seller form', () => {
    const form = { ...sellerFormValues(EMPTY_SELLER), name: ' Eva ', ico: '1234 5679', vatPayer: '1', dic: 'cz12345678' };
    const { seller, errors } = parseSellerForm(form);
    assert.deepEqual(errors, []);
    assert.equal(seller.name, 'Eva');
    assert.equal(seller.ico, '12345679');
    assert.equal(seller.dic, 'CZ12345678');
    assert.deepEqual(missingSellerFacts(seller), ['sídlo']);
    assert.match(parseSellerForm({ ...form, dic: 'CZ12' }).errors.join(), /DIČ má tvar/);
  });

  it('writes the terms as plain text with short lines', () => {
    const config = loadConfig({});
    const text = docAsText(termsDoc({ ...EMPTY_SELLER, name: 'Eva Ptáčková', ico: '12345679', address: 'Lipová 7' }, config));
    assert.match(text, /^OBCHODNÍ PODMÍNKY\n=+\n/);
    assert.match(text, /\n5\. Odstoupení od smlouvy\n-+\n/);
    for (const line of text.split('\n')) assert.ok(line.length <= 76 || !line.includes(' '), line);
  });
});
