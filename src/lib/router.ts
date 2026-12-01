// A small router. Patterns look like "/product/:slug".

export type Params = Record<string, string>;

type Route<C> = {
  method: string;
  parts: string[];
  handler: (ctx: C, params: Params) => Response | Promise<Response>;
};

export class Router<C> {
  private routes: Route<C>[] = [];

  on(method: string, pattern: string, handler: Route<C>["handler"]): this {
    this.routes.push({ method, parts: split(pattern), handler });
    return this;
  }

  get(pattern: string, handler: Route<C>["handler"]): this {
    return this.on("GET", pattern, handler);
  }

  post(pattern: string, handler: Route<C>["handler"]): this {
    return this.on("POST", pattern, handler);
  }

  /** Find a handler. Returns "method-not-allowed" if the path exists for another method. */
  match(method: string, path: string): { handler: Route<C>["handler"]; params: Params } | "method-not-allowed" | null {
    const parts = split(path);
    let pathMatched = false;
    for (const route of this.routes) {
      const params = matchParts(route.parts, parts);
      if (!params) continue;
      pathMatched = true;
      const m = method === "HEAD" ? "GET" : method;
      if (route.method === m) return { handler: route.handler, params };
    }
    return pathMatched ? "method-not-allowed" : null;
  }
}

function split(path: string): string[] {
  return path.split("/").filter((p) => p.length > 0);
}

function matchParts(pattern: string[], parts: string[]): Params | null {
  if (pattern.length !== parts.length) return null;
  const params: Params = {};
  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i]!;
    const v = parts[i]!;
    if (p.startsWith(":")) {
      try {
        params[p.slice(1)] = decodeURIComponent(v);
      } catch {
        return null;
      }
    } else if (p !== v) {
      return null;
    }
  }
  return params;
}
