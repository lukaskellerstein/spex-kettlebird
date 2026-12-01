import type { SetCookie } from './cookies.ts';
import type { SafeHtml } from './html.ts';

// Bytes sent as they are, with their type. With an `etag`, a request whose
// If-None-Match lists it gets 304 and no body.
export type FileResponse = {
  kind: 'file';
  status: number;
  body: Uint8Array;
  contentType: string;
  headers: Record<string, string>;
  etag?: string;
};

// What a route handler returns; the kernel turns it into the HTTP response.
export type RouteResponse =
  | { kind: 'html'; status: number; body: SafeHtml; cookies: SetCookie[] }
  | { kind: 'text'; status: number; body: string; headers: Record<string, string>; cookies: SetCookie[] }
  | { kind: 'redirect'; location: string; cookies: SetCookie[] }
  | { kind: 'not-found' }
  | FileResponse;

export type FileOptions = {
  contentType: string;
  headers?: Record<string, string>;
  // A quoted entity tag, for example "1a2b3c".
  etag?: string;
};

// A path on this store (`/…`, but not `//…` or `/\…`, which browsers read as
// another host), or an absolute http(s) URL such as the payment page.
function checkLocation(location: string): string {
  if (/[\u0000- \u007f]/.test(location)) throw new TypeError('redirect location must not hold spaces or control characters');
  if (location.startsWith('/')) {
    if (location.startsWith('//') || location.startsWith('/\\')) {
      throw new TypeError('redirect location must not start with // or /\\');
    }
    return location;
  }
  let url: URL | undefined;
  try {
    url = new URL(location);
  } catch {
    url = undefined;
  }
  if (url === undefined || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    throw new TypeError('redirect location must be a path starting with / or an absolute http(s) URL');
  }
  return location;
}

export const respond = {
  html(body: SafeHtml, { status = 200, cookies = [] }: { status?: number; cookies?: SetCookie[] } = {}): RouteResponse {
    return { kind: 'html', status, body, cookies };
  },
  // Plain text in UTF-8, with any extra headers.
  text(
    body: string,
    { status = 200, headers = {}, cookies = [] }: { status?: number; headers?: Record<string, string>; cookies?: SetCookie[] } = {},
  ): RouteResponse {
    return { kind: 'text', status, body, headers, cookies };
  },
  // 303 See Other, so a form post is followed by a GET (AD-3).
  redirect(location: string, { cookies = [] }: { cookies?: SetCookie[] } = {}): RouteResponse {
    return { kind: 'redirect', location: checkLocation(location), cookies };
  },
  // Rendered by the kernel with the face's not-found page.
  notFound(): RouteResponse {
    return { kind: 'not-found' };
  },
  file(body: Uint8Array, { contentType, headers = {}, etag }: FileOptions): RouteResponse {
    const response: FileResponse = { kind: 'file', status: 200, body, contentType, headers };
    if (etag !== undefined) response.etag = etag;
    return response;
  },
};
