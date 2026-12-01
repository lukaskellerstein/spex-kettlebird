import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';

/** A path to a data file that does not exist yet, in a new temp folder. */
export function freshDataFile(): string {
  return join(mkdtempSync(join(tmpdir(), 'kettlebird-')), 'data', 'kettlebird.sqlite');
}

/** Serves the app on a free port of 127.0.0.1. */
export async function serve(db: DatabaseSync): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createApp(db);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/** The HTML of each product card on the store page, by product name. */
export function cards(html: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [card] of html.matchAll(/<article class="product"[\s\S]*?<\/article>/g)) {
    const name = card.match(/<h3>([\s\S]*?)<\/h3>/)?.[1];
    if (name) found.set(name, card);
  }
  return found;
}
