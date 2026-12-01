import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PassThrough, Readable } from 'node:stream';
import { describe, test } from 'node:test';
import {
  bodyLimit,
  bodyTypeAccepted,
  declaredLength,
  discardBody,
  discardLimit,
  mediaType,
  parseMultipart,
  readBody,
} from './body.ts';

const photoRoute = { multipart: { maxBytes: 2 * 1024 * 1024 } };

describe('request bodies', () => {
  test('kernel: the limits are 64 KiB for forms, 1 MiB raw, and the cap plus 64 KiB for multipart', () => {
    assert.equal(bodyLimit('form'), 65_536);
    assert.equal(bodyLimit('raw'), 1_048_576);
    assert.equal(bodyLimit(photoRoute), 2 * 1024 * 1024 + 65_536);
    assert.equal(discardLimit, 8 * 1024 * 1024);
  });

  test('kernel: the media type is the Content-Type before any parameter, lower-cased', () => {
    assert.equal(mediaType(undefined), '');
    assert.equal(mediaType('Application/X-WWW-Form-URLEncoded; charset=UTF-8'), 'application/x-www-form-urlencoded');
    assert.equal(mediaType(' multipart/form-data ; boundary=x'), 'multipart/form-data');
  });

  test('kernel: multipart only where declared; a form route takes forms, a multipart route multipart/form-data', () => {
    const form = 'application/x-www-form-urlencoded';
    const multipart = 'multipart/form-data; boundary=x';
    const cases: [Parameters<typeof bodyTypeAccepted>[0], string | undefined, boolean][] = [
      [undefined, undefined, true],
      [undefined, 'text/plain', true],
      [undefined, multipart, false],
      [undefined, 'multipart/mixed; boundary=x', false],
      ['form', form, true],
      ['form', `${form}; charset=utf-8`, true],
      ['form', undefined, false],
      ['form', 'text/plain', false],
      ['form', 'application/json', false],
      ['form', multipart, false],
      ['raw', 'application/json', true],
      ['raw', undefined, true],
      ['raw', multipart, false],
      [photoRoute, multipart, true],
      [photoRoute, 'Multipart/Form-Data', true],
      [photoRoute, form, false],
      [photoRoute, 'multipart/mixed; boundary=x', false],
      [photoRoute, undefined, false],
    ];
    for (const [body, contentType, accepted] of cases) {
      assert.equal(bodyTypeAccepted(body, contentType), accepted, `${JSON.stringify(body)} ${String(contentType)}`);
    }
  });

  test('kernel: a declared Content-Length is read only when it is digits', () => {
    assert.equal(declaredLength(undefined), undefined);
    assert.equal(declaredLength('0'), 0);
    assert.equal(declaredLength('65537'), 65_537);
    assert.equal(declaredLength('1e3'), undefined);
  });

  test('kernel: a body within its limit is read whole, the limit itself included', async () => {
    const chunks = [Buffer.from('a'.repeat(40)), Buffer.from('b'.repeat(60))];
    const read = await readBody(Readable.from(chunks), 100, () => assert.fail('no overflow'));
    assert.ok(read.ok);
    assert.equal(read.bytes.toString(), `${'a'.repeat(40)}${'b'.repeat(60)}`);
  });

  test('kernel: one byte over the limit stops the read, and the rest is discarded', async () => {
    const stream = new PassThrough();
    const reading = readBody(stream, 100, () => {});
    stream.write(Buffer.alloc(60));
    stream.write(Buffer.alloc(41));
    const read = await reading;
    assert.deepEqual(read, { ok: false, reason: 'too-large' });
    // The rest still flows (and is dropped) until the stream ends.
    stream.write(Buffer.alloc(1000));
    stream.end();
    await new Promise((resolve) => stream.once('end', resolve));
  });

  test('kernel: a discarded body past the discard limit calls the overflow handler once', async () => {
    const stream = new PassThrough();
    let overflows = 0;
    discardBody(stream, () => {
      overflows += 1;
    });
    const mib = Buffer.alloc(1024 * 1024);
    for (let i = 0; i < 8; i += 1) stream.write(mib);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(overflows, 0, 'exactly the limit is fine');
    stream.write(Buffer.alloc(1));
    stream.write(mib);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(overflows, 1);
    stream.destroy();
  });

  test('kernel: a stream someone already reads is left alone', () => {
    const stream = new PassThrough();
    stream.on('data', () => {});
    let called = false;
    discardBody(stream, () => {
      called = true;
    });
    assert.equal(stream.listenerCount('data'), 1);
    assert.equal(called, false);
  });

  test('kernel: an aborted body is reported as such', async () => {
    const stream = new PassThrough();
    const reading = readBody(stream, 100, () => {});
    stream.write('abc');
    stream.destroy();
    assert.deepEqual(await reading, { ok: false, reason: 'aborted' });
  });

  test('kernel: multipart parses fields and files with the platform parser; malformed bodies give undefined', async () => {
    const bytes = Uint8Array.from({ length: 3000 }, (_, i) => (i * 37) % 256);
    const form = new FormData();
    form.set('title', 'Gaiwan ünï');
    form.set('photo', new Blob([bytes], { type: 'image/png' }), 'gaiwan.png');
    const request = new Request('http://x.invalid/', { method: 'POST', body: form });
    const contentType = request.headers.get('content-type') ?? '';
    const parsed = await parseMultipart(new Uint8Array(await request.arrayBuffer()), contentType);
    assert.ok(parsed);
    assert.equal(parsed.get('title'), 'Gaiwan ünï');
    const photo = parsed.get('photo');
    assert.ok(photo instanceof File);
    assert.equal(photo.name, 'gaiwan.png');
    const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
    assert.equal(hash(new Uint8Array(await photo.arrayBuffer())), hash(bytes));

    assert.equal(await parseMultipart(new TextEncoder().encode('garbage'), 'multipart/form-data; boundary=zzz'), undefined);
    assert.equal(await parseMultipart(new TextEncoder().encode('garbage'), 'multipart/form-data'), undefined);
  });
});
