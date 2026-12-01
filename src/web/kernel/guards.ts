// The checks every request passes before any route runs: the Host (AD-24) and
// the unsafe-request rule (AD-18); plus the security headers (AD-24) and the
// client's address (AD-24).

import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';

// AD-24's policy. `form-action` gains the payment adapter's checkout origin
// when E02 adds one.
export const contentSecurityPolicy =
  "default-src 'self'; img-src 'self' blob:; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'";

// The headers every response starts with; a route's own header of the same
// name (the photos' CSP) replaces the default.
export function securityHeaders(origin: URL): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': contentSecurityPolicy,
  };
  if (origin.protocol === 'https:') headers['Strict-Transport-Security'] = 'max-age=31536000';
  return headers;
}

const defaultPorts: Record<string, string> = { 'http:': '80', 'https:': '443' };

// The Host header values that name `origin`: its host, and, when the origin
// leaves the port out, the host with its scheme's default port.
export function allowedHosts(origin: URL): string[] {
  const hosts = [origin.host];
  const defaultPort = defaultPorts[origin.protocol];
  if (origin.port === '' && defaultPort !== undefined) hosts.push(`${origin.hostname}:${defaultPort}`);
  return hosts;
}

export function hostAllowed(host: string | undefined, hosts: readonly string[]): boolean {
  return host !== undefined && hosts.includes(host.toLowerCase());
}

export function isSafeMethod(method: string): boolean {
  return method === 'GET' || method === 'HEAD';
}

// AD-18: an unsafe request passes when Sec-Fetch-Site is exactly same-origin
// or none, or, when that header is absent, when Origin is exactly the store's.
export function unsafeRequestAllowed(headers: IncomingHttpHeaders, publicOrigin: string): boolean {
  const site = headers['sec-fetch-site'];
  if (site !== undefined) return site === 'same-origin' || site === 'none';
  return headers.origin === publicOrigin;
}

// AD-24's clientIp(req): with a trusted proxy, the rightmost non-empty
// X-Forwarded-For entry (the one that proxy added); otherwise the socket's.
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    // Node joins repeated headers with `, `; a list is joined the same way.
    const forwarded = req.headers['x-forwarded-for'];
    const entries = (Array.isArray(forwarded) ? forwarded.join(',') : (forwarded ?? ''))
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '');
    const last = entries.at(-1);
    if (last !== undefined) return last;
  }
  return req.socket.remoteAddress ?? '';
}
