import type { IncomingMessage } from 'node:http';

/** An answer with an HTTP status that the request asked for, not a bug in the store. */
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The biggest form body that the store reads. The store's forms send a few bytes. */
export const MAX_FORM_BYTES = 4096;

/** Reads a form that the browser sent with POST (application/x-www-form-urlencoded). */
export async function readForm(req: IncomingMessage, limit = MAX_FORM_BYTES): Promise<URLSearchParams> {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > limit) throw new HttpError(413, 'The form is too big.');

  const chunks: Buffer[] = [];
  let size = 0;
  // destroyOnReturn: false keeps the connection open, so the 413 answer still goes out.
  for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'The form is too big.');
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

/** The value of one cookie from the request, or undefined. */
export function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/**
 * True if a POST comes from a page of this store, and not from another site.
 * Browsers send Sec-Fetch-Site, and older ones send Origin. A request with
 * neither header does not come from a browser form on another site.
 */
export function isFromThisSite(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin' || site === 'none';
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  const host = req.headers.host;
  return origin === `http://${host}` || origin === `https://${host}`;
}
