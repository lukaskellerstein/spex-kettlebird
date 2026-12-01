// Every plain-word message of the store (contracts/operator.md → Messages,
// research R12). The texts are part of the contract. Change them there first.
//
// Some texts also live as copies in files that cannot load this module:
// `Start Kettlebird.command` (no-node, install-failed, getting ready, press
// Return) and `bin/start.mjs` (old-node, unexpected).
// tests/process/launcher.test.ts keeps the copies equal.

export type MessageId =
  | 'running'
  | 'first-start'
  | 'stopped'
  | 'port-busy'
  | 'port-denied'
  | 'sample-errors'
  | 'samples-unreadable'
  | 'db-unreadable'
  | 'db-not-writable'
  | 'newer-data'
  | 'old-node'
  | 'no-node'
  | 'install-failed'
  | 'unexpected';

/** An error that has its own plain-word message. */
export class StartError extends Error {
  readonly id: MessageId;
  readonly lines: string[];

  constructor(id: MessageId, options: { lines?: string[]; cause?: unknown } = {}) {
    super(id, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'StartError';
    this.id = id;
    this.lines = options.lines ?? [];
  }
}

export function running(url: string): string {
  return `The store is running. Open ${url} in your browser. To stop the store, close this window or press Control-C.`;
}

export function firstStart(n: number): string {
  return `This is the first start. The store now has ${n} sample products.`;
}

export function stopped(): string {
  return 'The store has stopped.';
}

export function portBusy(url: string): string {
  return `The store cannot start, because another program already uses ${url}. Maybe the store already runs in another window. If so, use that window. If not, close the other program and start the store again.`;
}

export function portDenied(url: string): string {
  return `The store cannot start, because this computer does not allow it to use ${url}. Ask your developer to pick another port.`;
}

export function sampleErrors(samples: string, lines: readonly string[]): string {
  return [
    `The store cannot start, because some sample products have errors. Nothing was saved. Ask your developer to fix these in ${samples}/products.json:`,
    ...lines,
  ].join('\n');
}

export function samplesUnreadable(samples: string): string {
  return `The store cannot start, because it cannot read the sample products in ${samples}/products.json. Ask your developer to check that file.`;
}

export function dbUnreadable(db: string): string {
  return `The store cannot start, because it cannot open its data file ${db}. If you just put back a copy, check that the copy is complete and has the name kettlebird.db. If that does not help, ask your developer.`;
}

export function dbNotWritable(db: string): string {
  return `The store cannot start, because it cannot write to ${db}. Check that this computer lets you change files in the data folder.`;
}

export function newerData(): string {
  return 'The store cannot start, because its data file was made by a newer version of the store. Start that newer version, or put back an older copy of the data folder.';
}

export function oldNode(version: string): string {
  return `The store cannot start, because it needs Node.js 26 or newer, and this computer has Node.js ${version}. Install Node.js 26 LTS from https://nodejs.org and start the store again.`;
}

export function noNode(): string {
  return 'The store cannot start, because Node.js is not installed. Install Node.js 26 LTS from https://nodejs.org and start the store again.';
}

export function installFailed(): string {
  return 'The store cannot get ready, because it could not download its parts. Check the internet connection and start the store again.';
}

export function unexpected(): string {
  return 'The store stopped because of an error it did not expect. Start it again. If this happens again, send the text in this window to your developer.';
}

export function gettingReady(): string {
  return 'Getting the store ready. This happens only once and needs the internet.';
}

export function pressReturn(): string {
  return 'Press Return to close this window.';
}

/** The line in the Terminal window when a page cannot read the data. */
export function pageReadError(): string {
  return 'The store could not read its data for a page. Details for a developer:';
}

/** The plain text, then an empty line, the details line, and the technical error. */
export function withDetails(plain: string, error: unknown): string {
  const details = error instanceof Error && error.stack ? error.stack : String(error);
  return `${plain}\n\nDetails for a developer:\n${details}`;
}

/** The settings that the messages name. */
export type MessageSettings = { url: string; dbLabel: string; samplesLabel: string };

/** The whole message for an error at start: plain words first, then details if there are any. */
export function describeStartError(error: unknown, settings: MessageSettings): string {
  if (error instanceof StartError) {
    const cause = error.cause;
    const details = (plain: string): string =>
      cause === undefined ? plain : withDetails(plain, cause);
    switch (error.id) {
      case 'sample-errors':
        return sampleErrors(settings.samplesLabel, error.lines);
      case 'samples-unreadable':
        return details(samplesUnreadable(settings.samplesLabel));
      case 'db-unreadable':
        return details(dbUnreadable(settings.dbLabel));
      case 'db-not-writable':
        return details(dbNotWritable(settings.dbLabel));
      case 'newer-data':
        return newerData();
    }
  }
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'EADDRINUSE') return withDetails(portBusy(settings.url), error);
  if (code === 'EACCES') return withDetails(portDenied(settings.url), error);
  return withDetails(unexpected(), error);
}

// ---------------------------------------------------------------------------
// Visitor texts of the basket (002 contracts/basket-ui.md → Texts).
// public/basket-core.js holds copies of storeClosed() and itemCount(), because
// the browser cannot load this module. tests/unit/basket-core.test.ts keeps
// the copies equal.

/** The closed text of 001 FR-016: the closed page, and a basket request that fails. */
export function storeClosed(): string {
  return 'The store is closed for a moment. Please try again later.';
}

export function inBasket(name: string): string {
  return `${name} is in your basket`;
}

export function noMoreInStock(): string {
  return 'We do not have more of this in stock';
}

export function outOfStock(): string {
  return 'Out of stock';
}

export function noLongerInStore(): string {
  return 'This product is no longer in the store';
}

export function droppedNamed(name: string): string {
  return `${name} is no longer in the store, so we took it out of your basket.`;
}

export function droppedUnnamed(): string {
  return 'A product is no longer in the store, so we took it out of your basket.';
}

export function basketEmpty(): string {
  return 'Your basket is empty';
}

export function shippingNote(): string {
  return 'Shipping is not in the total. It comes at the checkout.';
}

export function noScript(): string {
  return 'Turn on JavaScript in your browser to use the basket.';
}

/** The count in the basket link: "0 items", "1 item", "2 items". */
export function itemCount(n: number): string {
  return n === 1 ? '1 item' : `${n} items`;
}
