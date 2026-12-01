// Cookies in and out (AD-11, AD-17). The store sets only its two cookies, and
// always HttpOnly and SameSite=Lax; the kernel adds Secure on https.

// The only cookies the store sets (Consistency conventions).
export type CookieName = 'kb_basket' | 'kb_owner';

// A cookie to set or delete, rendered by the kernel once it knows the origin.
export type SetCookie = {
  name: CookieName;
  value: string;
  path: string;
  maxAgeSeconds?: number;
};

const cookiePath = /^\/[A-Za-z0-9/_.-]*$/;

function checkPath(path: string): string {
  if (!cookiePath.test(path)) throw new TypeError(`cookie path must match ${String(cookiePath)}`);
  return path;
}

// Sets `name` to `value` (percent-encoded on the wire) for `path` (default `/`);
// with `maxAgeSeconds` it outlives the browser session.
export function setCookie(
  name: CookieName,
  value: string,
  { path = '/', maxAgeSeconds }: { path?: string; maxAgeSeconds?: number } = {},
): SetCookie {
  const cookie: SetCookie = { name, value, path: checkPath(path) };
  if (maxAgeSeconds !== undefined) {
    if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds <= 0) {
      throw new TypeError('cookie maxAgeSeconds must be a positive integer');
    }
    cookie.maxAgeSeconds = maxAgeSeconds;
  }
  return cookie;
}

// Deletes `name` for `path` (default `/`): an empty value that expires at once.
export function deleteCookie(name: CookieName, { path = '/' }: { path?: string } = {}): SetCookie {
  return { name, value: '', path: checkPath(path), maxAgeSeconds: 0 };
}

// The Set-Cookie header value for `cookie`; Secure when the origin is https.
export function renderSetCookie(cookie: SetCookie, { secure }: { secure: boolean }): string {
  const parts = [`${cookie.name}=${encodeURIComponent(cookie.value)}`, `Path=${cookie.path}`];
  if (cookie.maxAgeSeconds !== undefined) parts.push(`Max-Age=${cookie.maxAgeSeconds}`);
  parts.push('HttpOnly', 'SameSite=Lax');
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function decodeValue(value: string): string | undefined {
  const unquoted = value.length >= 2 && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
  try {
    return decodeURIComponent(unquoted);
  } catch {
    return undefined;
  }
}

// The Cookie header's name=value pairs. The object has no prototype, the first
// of a repeated name wins, and pairs with no name, no `=` or a value that does
// not percent-decode are left out.
export function parseCookies(header: string | undefined): Readonly<Record<string, string>> {
  const cookies: Record<string, string> = Object.create(null) as Record<string, string>;
  if (header === undefined) return cookies;
  for (const pair of header.split(';')) {
    const equals = pair.indexOf('=');
    if (equals === -1) continue;
    const name = pair.slice(0, equals).trim();
    if (name === '' || Object.hasOwn(cookies, name)) continue;
    const value = decodeValue(pair.slice(equals + 1).trim());
    if (value !== undefined) cookies[name] = value;
  }
  return cookies;
}
