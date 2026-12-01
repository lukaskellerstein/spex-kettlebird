import type { RouteResponse } from './respond.ts';

// Every route carries the label its request timing is counted under (AD-23).
export type TimingLabel = 'shop' | 'checkout' | 'admin' | 'system';

export type RouteRequest = {
  method: string;
  // The request-target up to `?` or `#`, still percent-encoded.
  path: string;
  // Decoded values of the pattern's `:name` segments.
  params: Record<string, string>;
};

export type RouteHandler = (req: RouteRequest) => RouteResponse | Promise<RouteResponse>;

export type RouteOptions = { label: TimingLabel };

export type Route = {
  method: string;
  pattern: string;
  label: TimingLabel;
  handler: RouteHandler;
};

export type RouteMatch =
  | { kind: 'found'; route: Route; params: Record<string, string> }
  | { kind: 'method-not-allowed'; allow: string[] }
  | { kind: 'not-found' };

export type Router = {
  get(pattern: string, handler: RouteHandler, options: RouteOptions): void;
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

export function createRouter(): Router {
  const routes: CompiledRoute[] = [];

  function add(method: string, pattern: string, handler: RouteHandler, { label }: RouteOptions): void {
    if (!methodName.test(method)) throw new Error(`bad route method: ${method}`);
    if (routes.some((route) => route.method === method && route.pattern === pattern)) {
      throw new Error(`route registered twice: ${method} ${pattern}`);
    }
    routes.push({ method, pattern, label, handler, segments: compilePattern(pattern) });
  }

  function match(method: string, path: string): RouteMatch {
    const candidates: { route: CompiledRoute; params: Record<string, string> }[] = [];
    for (const route of routes) {
      const params = matchSegments(route.segments, path);
      if (params !== undefined) candidates.push({ route, params });
    }
    if (candidates.length === 0) return { kind: 'not-found' };

    const exact = candidates.find((candidate) => candidate.route.method === method);
    const viaGet = method === 'HEAD' ? candidates.find((candidate) => candidate.route.method === 'GET') : undefined;
    const found = exact ?? viaGet;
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
    add,
    match,
  };
}
