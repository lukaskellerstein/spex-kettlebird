import type { RouteResponse } from './respond.ts';

// Every route carries the label its request timing is counted under (AD-23).
export type TimingLabel = 'shop' | 'checkout' | 'admin' | 'system';

// The body a route accepts (AD-18). The kernel reads it, within its limit,
// before the handler runs; a route that declares none never sees a body.
// - `form`: application/x-www-form-urlencoded, up to 64 KiB;
// - `raw`: any type but multipart, up to 1 MiB (the webhook);
// - `multipart`: multipart/form-data, up to `maxBytes` plus 64 KiB of overhead.
export type RouteBody = 'form' | 'raw' | { multipart: { maxBytes: number } };

export type RouteRequest = {
  method: string;
  // The request-target up to `?` or `#`, still percent-encoded.
  path: string;
  // Decoded values of the pattern's `:name` segments.
  params: Record<string, string>;
  // The request-target's query string.
  query: URLSearchParams;
  // The Cookie header's pairs, values percent-decoded; the first of a repeated
  // name wins, and a value that does not decode is left out.
  cookies: Readonly<Record<string, string>>;
  // The client's address (AD-24): the socket's, or with TRUST_PROXY=1 the
  // rightmost X-Forwarded-For entry.
  clientIp: string;
  // The body, for a route that declared that kind; any other call throws.
  form(): URLSearchParams;
  rawBody(): Uint8Array;
  multipart(): FormData;
};

export type RouteHandler = (req: RouteRequest) => RouteResponse | Promise<RouteResponse>;

export type RouteOptions = { label: TimingLabel; body?: RouteBody };

export type Route = {
  method: string;
  pattern: string;
  label: TimingLabel;
  body?: RouteBody;
  handler: RouteHandler;
};

export type RouteMatch =
  | { kind: 'found'; route: Route; params: Record<string, string> }
  | { kind: 'method-not-allowed'; allow: string[] }
  | { kind: 'not-found' };

export type Router = {
  get(pattern: string, handler: RouteHandler, options: RouteOptions): void;
  post(pattern: string, handler: RouteHandler, options: RouteOptions): void;
  add(method: string, pattern: string, handler: RouteHandler, options: RouteOptions): void;
  match(method: string, path: string): RouteMatch;
};

type Segment = { kind: 'literal'; text: string } | { kind: 'param'; name: string };

type CompiledRoute = Route & { segments: Segment[] };

const paramSegment = /^:([A-Za-z][A-Za-z0-9]*)$/;
const methodName = /^[A-Z]+$/;

function compilePattern(pattern: string): Segment[] {
  if (!pattern.startsWith('/')) throw new Error(`route pattern must start with "/": ${pattern}`);
  return pattern
    .slice(1)
    .split('/')
    .map((text): Segment => {
      const param = paramSegment.exec(text);
      if (param?.[1] !== undefined) return { kind: 'param', name: param[1] };
      if (text.includes(':')) throw new Error(`bad route parameter in pattern: ${pattern}`);
      return { kind: 'literal', text };
    });
}

// The path is the request-target up to `?` or `#`; it is never resolved
// against the Host header.
export function requestPath(target: string): string {
  const end = target.search(/[?#]/);
  return end === -1 ? target : target.slice(0, end);
}

// The query is what follows the path's `?`, up to any `#`.
export function requestQuery(target: string): URLSearchParams {
  const end = target.search(/[?#]/);
  if (end === -1 || target[end] === '#') return new URLSearchParams();
  const rest = target.slice(end + 1);
  const hash = rest.indexOf('#');
  return new URLSearchParams(hash === -1 ? rest : rest.slice(0, hash));
}

function decodeSegment(text: string): string | undefined {
  try {
    return decodeURIComponent(text);
  } catch {
    return undefined;
  }
}

// Literal segments compare as written; a `:name` captures one non-empty segment.
// A segment that cannot be percent-decoded matches nothing.
function matchSegments(segments: Segment[], path: string): Record<string, string> | undefined {
  if (!path.startsWith('/')) return undefined;
  const parts = path.slice(1).split('/');
  if (parts.length !== segments.length) return undefined;
  const params: Record<string, string> = {};
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    const part = parts[i];
    if (segment === undefined || part === undefined) return undefined;
    if (segment.kind === 'literal') {
      if (part !== segment.text) return undefined;
    } else {
      if (part === '') return undefined;
      const value = decodeSegment(part);
      if (value === undefined) return undefined;
      params[segment.name] = value;
    }
  }
  return params;
}

// The pattern's shape: param names do not count, so /p/:slug and /p/:id share one.
function shapeOf(segments: Segment[]): string {
  return segments.map((segment) => (segment.kind === 'literal' ? `/${segment.text}` : '/:')).join('');
}

// Negative when a is more specific than b: at the first position where one
// has a literal and the other a :param, the literal wins.
function compareSpecificity(a: Segment[], b: Segment[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const aKind = a[i]?.kind;
    const bKind = b[i]?.kind;
    if (aKind !== bKind) return aKind === 'literal' ? -1 : 1;
  }
  return 0;
}

export function createRouter(): Router {
  const routes: (CompiledRoute & { shape: string })[] = [];

  function add(method: string, pattern: string, handler: RouteHandler, { label, body }: RouteOptions): void {
    if (!methodName.test(method)) throw new Error(`bad route method: ${method}`);
    if (body !== undefined && (method === 'GET' || method === 'HEAD')) {
      throw new Error(`a ${method} route takes no body: ${pattern}`);
    }
    if (body !== undefined && typeof body === 'object') {
      const { maxBytes } = body.multipart;
      if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
        throw new Error(`multipart maxBytes must be a positive integer: ${pattern}`);
      }
    }
    const segments = compilePattern(pattern);
    const shape = shapeOf(segments);
    const clash = routes.find((route) => route.method === method && route.shape === shape);
    if (clash !== undefined) {
      throw new Error(`route registered twice: ${method} ${pattern} (same shape as ${clash.pattern})`);
    }
    const route: CompiledRoute & { shape: string } = { method, pattern, label, handler, segments, shape };
    if (body !== undefined) route.body = body;
    routes.push(route);
  }

  function match(method: string, path: string): RouteMatch {
    const candidates: { route: CompiledRoute; params: Record<string, string> }[] = [];
    for (const route of routes) {
      const params = matchSegments(route.segments, path);
      if (params !== undefined) candidates.push({ route, params });
    }
    if (candidates.length === 0) return { kind: 'not-found' };

    // Among the routes for this method (GET also serves HEAD), the most
    // specific wins; on a tie, the route registered for the exact method.
    let found: (typeof candidates)[number] | undefined;
    for (const candidate of candidates) {
      const { route } = candidate;
      if (route.method !== method && !(method === 'HEAD' && route.method === 'GET')) continue;
      if (found === undefined) {
        found = candidate;
        continue;
      }
      const order = compareSpecificity(route.segments, found.route.segments);
      if (order < 0 || (order === 0 && route.method === method)) found = candidate;
    }
    if (found !== undefined) return { kind: 'found', route: found.route, params: found.params };

    const allow: string[] = [];
    for (const { route } of candidates) {
      if (!allow.includes(route.method)) allow.push(route.method);
      if (route.method === 'GET' && !allow.includes('HEAD')) allow.push('HEAD');
    }
    return { kind: 'method-not-allowed', allow };
  }

  return {
    get: (pattern, handler, options) => add('GET', pattern, handler, options),
    post: (pattern, handler, options) => add('POST', pattern, handler, options),
    add,
    match,
  };
}
