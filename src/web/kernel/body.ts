// Request bodies (AD-18): a route declares the one kind it reads, the kernel
// checks the type before reading, and counts bytes as they stream in, never
// trusting Content-Length.

import type { Readable } from 'node:stream';
import type { RouteBody } from './router.ts';

export const formBodyLimit = 65_536;
export const rawBodyLimit = 1_048_576;
// Boundaries, part headers and the other fields around a multipart file.
export const multipartOverhead = 65_536;
// A body nobody reads is discarded so the answer reaches the client; past this
// many bytes the connection is cut instead.
export const discardLimit = 8 * 1024 * 1024;

export function bodyLimit(body: RouteBody): number {
  if (body === 'form') return formBodyLimit;
  if (body === 'raw') return rawBodyLimit;
  return body.multipart.maxBytes + multipartOverhead;
}

// The Content-Type's type/subtype, lower-cased, without parameters; '' when absent.
export function mediaType(contentType: string | undefined): string {
  if (contentType === undefined) return '';
  const semicolon = contentType.indexOf(';');
  return (semicolon === -1 ? contentType : contentType.slice(0, semicolon)).trim().toLowerCase();
}

// Whether a request of this Content-Type may reach a route declaring `body`:
// multipart only where declared; a form route takes URL-encoded forms only,
// a multipart route multipart/form-data only. Otherwise the answer is 415.
export function bodyTypeAccepted(body: RouteBody | undefined, contentType: string | undefined): boolean {
  const type = mediaType(contentType);
  const multipartRoute = typeof body === 'object';
  if (type.startsWith('multipart/') && !multipartRoute) return false;
  if (body === 'form') return type === 'application/x-www-form-urlencoded';
  if (multipartRoute) return type === 'multipart/form-data';
  return true;
}

// Content-Length as a number; undefined when absent (a chunked body).
export function declaredLength(header: string | undefined): number | undefined {
  if (header === undefined || !/^\d+$/.test(header)) return undefined;
  return Number(header);
}

export type BodyRead = { ok: true; bytes: Buffer } | { ok: false; reason: 'too-large' | 'aborted' };

// Counts and drops every further byte; `onOverflow` runs once past discardLimit.
function discardRest(stream: Readable, onOverflow: () => void): void {
  let size = 0;
  const onData = (chunk: Buffer): void => {
    size += chunk.byteLength;
    if (size > discardLimit) {
      stream.off('data', onData);
      onOverflow();
    }
  };
  stream.on('data', onData);
  stream.on('error', () => {});
  stream.resume();
}

// Discards a body no one has started to read, so a response sent early
// (a refusal, or a route that reads no body) is not lost to a reset; the
// connection then stays open for the next request.
export function discardBody(stream: Readable, onOverflow: () => void): void {
  if (stream.readableFlowing !== null || stream.readableEnded) return;
  discardRest(stream, onOverflow);
}

// Reads the whole body, or stops at limit + 1 bytes and discards the rest.
export function readBody(stream: Readable, limit: number, onOverflow: () => void): Promise<BodyRead> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    function finish(result: BodyRead): void {
      stream.off('data', onData);
      stream.off('end', onEnd);
      stream.off('error', onAborted);
      stream.off('close', onAborted);
      resolve(result);
    }
    function onData(chunk: Buffer): void {
      size += chunk.byteLength;
      if (size > limit) {
        chunks.length = 0;
        finish({ ok: false, reason: 'too-large' });
        discardRest(stream, onOverflow);
        return;
      }
      chunks.push(chunk);
    }
    function onEnd(): void {
      finish({ ok: true, bytes: Buffer.concat(chunks, size) });
    }
    function onAborted(): void {
      finish({ ok: false, reason: 'aborted' });
    }
    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onAborted);
    stream.on('close', onAborted);
  });
}

// Parses a multipart/form-data body with the platform's parser; undefined when
// it is malformed (the answer is then 400).
export async function parseMultipart(bytes: Uint8Array, contentType: string): Promise<FormData | undefined> {
  try {
    const request = new Request('http://kernel.invalid/', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: new Uint8Array(bytes),
    });
    return await request.formData();
  } catch {
    return undefined;
  }
}
