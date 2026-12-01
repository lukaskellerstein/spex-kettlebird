import type { IncomingMessage } from 'node:http';

/** An answer for the visitor: a status and a short message for the page. */
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

/**
 * True for a form that another web site sent to the store. A form on another
 * site must not change the visitor's basket. Browsers send Sec-Fetch-Site;
 * older ones send Origin. A request with neither does not come from a form
 * on another site.
 */
export function isCrossSite(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site) return site !== 'same-origin' && site !== 'none';
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host !== req.headers.host;
  } catch {
    return true;
  }
}

/** Reads a form that a browser posts. */
export async function readForm(req: IncomingMessage, limit = 2048): Promise<URLSearchParams> {
  const type = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/x-www-form-urlencoded') {
    throw new HttpError(415, 'The store did not understand that form.');
  }
  if (Number(req.headers['content-length']) > limit) throw new HttpError(413, 'That form is too large.');
  const chunks: Buffer[] = [];
  let size = 0;
  // destroyOnReturn: false keeps the connection open, so the error page still reaches the visitor.
  for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'That form is too large.');
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

/** A whole number from a form field, from `min` up. Anything else is a bad request. */
export function wholeNumber(value: string | null, min: number): number {
  if (value === null || !/^\d{1,9}$/.test(value) || Number(value) < min) {
    throw new HttpError(400, 'Please go back to the store and try again.');
  }
  return Number(value);
}
