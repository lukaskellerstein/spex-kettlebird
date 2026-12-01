import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as m from '../../src/messages.ts';

const url = 'http://localhost:4545';

describe('messages (contracts/operator.md → Messages)', () => {
  it('running', () => {
    assert.equal(
      m.running(url),
      'The store is running. Open http://localhost:4545 in your browser. To stop the store, close this window or press Control-C.',
    );
  });

  it('first-start', () => {
    assert.equal(
      m.firstStart(22),
      'This is the first start. The store now has 22 sample products.',
    );
  });

  it('stopped', () => {
    assert.equal(m.stopped(), 'The store has stopped.');
  });

  it('port-busy', () => {
    assert.equal(
      m.portBusy(url),
      'The store cannot start, because another program already uses http://localhost:4545. Maybe the store already runs in another window. If so, use that window. If not, close the other program and start the store again.',
    );
  });

  it('port-denied', () => {
    assert.equal(
      m.portDenied(url),
      'The store cannot start, because this computer does not allow it to use http://localhost:4545. Ask your developer to pick another port.',
    );
  });

  it('sample-errors puts one error line on each new line', () => {
    assert.equal(
      m.sampleErrors('samples', [
        'Sample product 1 ("Sencha"): the price must be more than 0 Kč.',
        'Sample product 2 has no name.',
      ]),
      [
        'The store cannot start, because some sample products have errors. Nothing was saved. Ask your developer to fix these in samples/products.json:',
        'Sample product 1 ("Sencha"): the price must be more than 0 Kč.',
        'Sample product 2 has no name.',
      ].join('\n'),
    );
  });

  it('samples-unreadable', () => {
    assert.equal(
      m.samplesUnreadable('samples'),
      'The store cannot start, because it cannot read the sample products in samples/products.json. Ask your developer to check that file.',
    );
  });

  it('db-unreadable', () => {
    assert.equal(
      m.dbUnreadable('data/kettlebird.db'),
      'The store cannot start, because it cannot open its data file data/kettlebird.db. If you just put back a copy, check that the copy is complete and has the name kettlebird.db. If that does not help, ask your developer.',
    );
  });

  it('db-not-writable', () => {
    assert.equal(
      m.dbNotWritable('data/kettlebird.db'),
      'The store cannot start, because it cannot write to data/kettlebird.db. Check that this computer lets you change files in the data folder.',
    );
  });

  it('newer-data', () => {
    assert.equal(
      m.newerData(),
      'The store cannot start, because its data file was made by a newer version of the store. Start that newer version, or put back an older copy of the data folder.',
    );
  });

  it('old-node', () => {
    assert.equal(
      m.oldNode('20.11.1'),
      'The store cannot start, because it needs Node.js 26 or newer, and this computer has Node.js 20.11.1. Install Node.js 26 LTS from https://nodejs.org and start the store again.',
    );
  });

  it('no-node', () => {
    assert.equal(
      m.noNode(),
      'The store cannot start, because Node.js is not installed. Install Node.js 26 LTS from https://nodejs.org and start the store again.',
    );
  });

  it('install-failed', () => {
    assert.equal(
      m.installFailed(),
      'The store cannot get ready, because it could not download its parts. Check the internet connection and start the store again.',
    );
  });

  it('unexpected', () => {
    assert.equal(
      m.unexpected(),
      'The store stopped because of an error it did not expect. Start it again. If this happens again, send the text in this window to your developer.',
    );
  });

  it('launcher and page texts', () => {
    assert.equal(
      m.gettingReady(),
      'Getting the store ready. This happens only once and needs the internet.',
    );
    assert.equal(m.pressReturn(), 'Press Return to close this window.');
    assert.equal(
      m.pageReadError(),
      'The store could not read its data for a page. Details for a developer:',
    );
  });
});

describe('basket texts (002 contracts/basket-ui.md → Texts)', () => {
  it('has the exact words', () => {
    assert.equal(m.storeClosed(), 'The store is closed for a moment. Please try again later.');
    assert.equal(m.inBasket('Sencha'), 'Sencha is in your basket');
    assert.equal(m.noMoreInStock(), 'We do not have more of this in stock');
    assert.equal(m.outOfStock(), 'Out of stock');
    assert.equal(m.noLongerInStore(), 'This product is no longer in the store');
    assert.equal(
      m.droppedNamed("Pu'er"),
      "Pu'er is no longer in the store, so we took it out of your basket.",
    );
    assert.equal(
      m.droppedUnnamed(),
      'A product is no longer in the store, so we took it out of your basket.',
    );
    assert.equal(m.basketEmpty(), 'Your basket is empty');
    assert.equal(m.shippingNote(), 'Shipping is not in the total. It comes at the checkout.');
    assert.equal(m.noScript(), 'Turn on JavaScript in your browser to use the basket.');
  });

  it('counts items in English', () => {
    assert.equal(m.itemCount(0), '0 items');
    assert.equal(m.itemCount(1), '1 item');
    assert.equal(m.itemCount(2), '2 items');
    assert.equal(m.itemCount(57), '57 items');
  });

  it('the closed page still shows the same text', async () => {
    const { renderClosedPage } = await import('../../src/web/pages/closed-page.ts');
    const page = String(await renderClosedPage());
    assert.ok(
      page.includes(
        '<p class="closed">The store is closed for a moment. Please try again later.</p>',
      ),
    );
  });
});

describe('withDetails', () => {
  it('adds an empty line, the details line, and the stack', () => {
    const error = new Error('boom');
    assert.equal(
      m.withDetails('Plain text.', error),
      `Plain text.\n\nDetails for a developer:\n${error.stack}`,
    );
  });

  it('uses the text of a value with no stack', () => {
    assert.equal(
      m.withDetails('Plain text.', 'just a string'),
      'Plain text.\n\nDetails for a developer:\njust a string',
    );
  });
});

describe('StartError', () => {
  it('has an id and is an Error', () => {
    const error = new m.StartError('newer-data');
    assert.equal(error.id, 'newer-data');
    assert.ok(error instanceof Error);
    assert.deepEqual(error.lines, []);
  });

  it('keeps the lines and the cause', () => {
    const cause = new Error('inner');
    const error = new m.StartError('sample-errors', { lines: ['a', 'b'], cause });
    assert.deepEqual(error.lines, ['a', 'b']);
    assert.equal(error.cause, cause);
  });
});

describe('describeStartError (research R12)', () => {
  const config = {
    url: 'http://localhost:4545',
    dbLabel: 'data/kettlebird.db',
    samplesLabel: 'samples',
  };
  const listenError = (code: string): Error =>
    Object.assign(new Error(`listen ${code}: 127.0.0.1:4545`), { code });

  it('EADDRINUSE gives port-busy with details', () => {
    const error = listenError('EADDRINUSE');
    assert.equal(m.describeStartError(error, config), m.withDetails(m.portBusy(config.url), error));
  });

  it('EACCES gives port-denied with details', () => {
    const error = listenError('EACCES');
    assert.equal(
      m.describeStartError(error, config),
      m.withDetails(m.portDenied(config.url), error),
    );
  });

  it('sample-errors gives the lines and no details', () => {
    const error = new m.StartError('sample-errors', { lines: ['Sample product 2 has no name.'] });
    assert.equal(
      m.describeStartError(error, config),
      m.sampleErrors('samples', ['Sample product 2 has no name.']),
    );
  });

  it('samples-unreadable, db-unreadable, db-not-writable give details of the cause', () => {
    const cause = new Error('ENOENT: no such file');
    assert.equal(
      m.describeStartError(new m.StartError('samples-unreadable', { cause }), config),
      m.withDetails(m.samplesUnreadable('samples'), cause),
    );
    assert.equal(
      m.describeStartError(new m.StartError('db-unreadable', { cause }), config),
      m.withDetails(m.dbUnreadable('data/kettlebird.db'), cause),
    );
    assert.equal(
      m.describeStartError(new m.StartError('db-not-writable', { cause }), config),
      m.withDetails(m.dbNotWritable('data/kettlebird.db'), cause),
    );
  });

  it('newer-data gives its text with no details', () => {
    assert.equal(m.describeStartError(new m.StartError('newer-data'), config), m.newerData());
  });

  it('any other error gives unexpected with details', () => {
    const error = new TypeError('x is not a function');
    assert.equal(m.describeStartError(error, config), m.withDetails(m.unexpected(), error));
  });
});
