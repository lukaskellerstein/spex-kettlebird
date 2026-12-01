import type { SafeHtml } from './html.ts';

// What a route handler returns; the kernel turns it into the HTTP response.
export type RouteResponse =
  | { kind: 'html'; status: number; body: SafeHtml }
  | { kind: 'not-found' };

export const respond = {
  html(body: SafeHtml, { status = 200 }: { status?: number } = {}): RouteResponse {
    return { kind: 'html', status, body };
  },
  // Rendered by the kernel with the face's not-found page.
  notFound(): RouteResponse {
    return { kind: 'not-found' };
  },
};
