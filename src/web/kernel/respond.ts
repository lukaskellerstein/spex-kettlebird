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
export type RouteResponse = { kind: 'html'; status: number; body: SafeHtml } | { kind: 'not-found' } | FileResponse;

export type FileOptions = {
  contentType: string;
  headers?: Record<string, string>;
  // A quoted entity tag, for example "1a2b3c".
  etag?: string;
};

export const respond = {
  html(body: SafeHtml, { status = 200 }: { status?: number } = {}): RouteResponse {
    return { kind: 'html', status, body };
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
