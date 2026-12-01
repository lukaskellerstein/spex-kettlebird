// Small helpers for what a request brings: one cookie, the origin of a form,
// and a short form body. Node has no cookie or form parser built in, and the
// store needs only these.

import type { IncomingMessage } from 'node:http';

/** The value of one cookie, or undefined when the request has no such cookie. */
export function readCookie(req: IncomingMessage, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

/**
 * True only when the form comes from a page of this store: the host of the
 * `Origin` header equals the `Host` header. Only the host counts, not the
 * scheme, so an HTTPS proxy in front of the store still passes.
 */
export function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host || origin === 'null') return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  return url.host.toLowerCase() === host.toLowerCase();
}

/** A form the store cannot use. `status` is the answer the route sends. */
export class FormError extends Error {
  readonly status: 400 | 413;
  constructor(status: 400 | 413, message: string) {
    super(message);
    this.status = status;
  }
}

export const FORM_LIMIT_BYTES = 1024;

/**
 * Reads an `application/x-www-form-urlencoded` body of at most `limit` bytes.
 * When the body is too large, it stops collecting at once and throws a 413
 * FormError. The rest of the body is thrown away while the route answers and
 * closes the connection: a socket closed with unread data can reset before the
 * client reads the answer.
 */
export function readForm(req: IncomingMessage, limit = FORM_LIMIT_BYTES): Promise<URLSearchParams> {
  const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/x-www-form-urlencoded') {
    return Promise.reject(new FormError(400, `the body is "${type || 'nothing'}", not a form`));
  }
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    req.resume();
    return Promise.reject(new FormError(413, `the form has ${declared} bytes; the limit is ${limit}`));
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (result: () => void) => {
      if (done) return;
      done = true;
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('close', onClose);
      result();
    };
    const onData = (chunk: Buffer | string) => {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      size += bytes.byteLength;
      if (size > limit) {
        finish(() => reject(new FormError(413, `the form has more than ${limit} bytes`)));
        req.resume();
        return;
      }
      chunks.push(bytes);
    };
    const onEnd = () => finish(() => resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))));
    const onError = (err: Error) => finish(() => reject(err));
    const onClose = () => finish(() => reject(new Error('the request closed before the form was complete')));
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('close', onClose);
  });
}
