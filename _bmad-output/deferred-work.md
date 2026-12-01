- source_plan: `_bmad-output/plan-002-basket.md`
  summary: The basket's cross-site check (`isCrossOrigin` in `src/server.ts`) compares the `Origin` host with the raw `Host` header, so a reverse proxy that rewrites `Host` would make every basket click a `403`.
  evidence: Unverified (medium if true). Settled once the hosting setup is chosen: check which `Host` header reaches the store behind the proxy, or compare against a configured public origin instead.
