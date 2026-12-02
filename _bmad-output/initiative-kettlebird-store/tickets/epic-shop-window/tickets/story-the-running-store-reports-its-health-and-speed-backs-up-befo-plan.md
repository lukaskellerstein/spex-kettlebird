---
title: 'Story 1.3: /health, request timing and its records, job runner, backup before migrations, newer-file refusal, security headers, Host/CSRF/body guards and the request helpers'
type: feature
ticket: '3'
created: '2026-12-01'
status: in-review
baseline_revision: '4ff017532e8ee4d5707b36402b761e5dfd92efe3'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-kettlebird-store/tickets/epic-shop-window/tickets/story-the-running-store-reports-its-health-and-speed-backs-up-befo.md'
  - '{project-root}/_bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** The running store has no uptime source, no speed record, no copy before an upgrade, no refusal of a newer data file, no security headers and no guard against foreign hosts, cross-site posts or huge bodies; and the kernel lacks the request helpers E02/E03 need (R8–R12, story ACs 1–13).

**Approach:** Add the `ops` module (job runner, request-timing histograms in `request_timings`, `backup()`, health check, file-mode check), make `migrate()` refuse unknown recorded migrations and take a backup before applying pending ones to a file that already records migrations, add `/health`, and extend the kernel with security headers, the Host check (421), the unsafe-request check (403), declared body kinds with streamed limits (413/415/400), query/cookie/form/multipart/raw-body helpers, cookies, `redirect`, `text`, client IP and per-request timing; wire it in `createApp`/`main.ts` (jobs, SIGTERM flush), extend settings and the harness, and prove ACs 1–13 with HTTP and process tests.

## Boundaries & Constraints

**Always:**
- Everything stories 1.1/1.2 list under Always still holds: spine AD-1..AD-7, AD-15, AD-18, AD-20..AD-25 and Consistency conventions; erasable syntax, `.ts` imports, `import type`, named exports, kebab-case, `index.ts` as each module's only public entry; only `settings.ts` reads `process.env`; only `src/web/kernel/` imports `node:http`; `request_timings` SQL only in `src/ops/`; `ops` never imports `web/` and `src/ops/jobs.ts` imports only `src/lib/`; no module-level singletons; JSON-line logs via `src/lib/log.ts`, never setting values (paths included), cookies, bodies, raw paths, query strings or adapter messages; every table STRICT.
- Shop pages, stock marks and story 1.2's photo headers do not change (photos keep `default-src 'none'; sandbox`).
- Guards fail closed: no route runs before the Host and unsafe-request checks pass; no route sees a body over its limit or of a kind it did not declare.
- New tests are named `story 1.3 AC n: …`; other new tests use area prefixes (`kernel:`, `ops:`, `migrate:`, `settings:`). Servers listen on port 0 or `freePort()`; spawned processes keep the clean-env `spawnStore`.

**Never:**
- New dependencies, a build step, client script, `--watch` in tests.
- E06's work: the store-health page, daily backup job, retention, Download backup, `backup`/`restore`/`migrate` CLI commands, PID lock, `LOG_LEVEL`, settings guide. E02's: webhook route and its origin-check exemption, basket cookie use, payment origin in `form-action`. E03's: admin router, owner guard, form token, AD-17 path rules, a cookie-keeping harness client.
- Restructuring story 1.1's `html.ts` or `router.ts` beyond the additions below; any edit under `_bmad/`, `.claude/`, or to `AGENTS.md`, `CLAUDE.md`, `skills-lock.json`, `IDEA.md`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Health | `GET`/`HEAD /health`, no cookie | 200 `text/plain; charset=utf-8`, body exactly `ok`, `Cache-Control: no-store`, no `Set-Cookie` | db closed or `SELECT 1` throws → 503 `unavailable` |
| Timing line | `GET /product/<slug>?utm=x` | one `request` log line `{time, method, route:'/product/:slug', status, ms, label:'shop'}`; slug and `utm` in no log line | no route / 405 / 421 / 403 → `route:'(none)'`, `label:'system'` |
| Host | `PUBLIC_ORIGIN=https://shop.example`, Host `evil.example`, missing, `shop.example:8443`, `x@shop.example` | 421 `text/plain`, no route runs | `shop.example` and `shop.example:443` pass |
| Unsafe method | POST/PUT/PATCH/DELETE (any non-GET/HEAD) with SFS `cross-site`/`same-site`/other; no SFS + foreign or `null` Origin; neither | 403 before routing (also on unrouted paths) | SFS `same-origin`/`none`, or no SFS + Origin = PUBLIC_ORIGIN → routing (404 if unrouted) |
| Body too big | form > 65 536 B, raw > 1 048 576 B, multipart > cap + 65 536 B; chunked or declared | 413, handler not called, response delivered (lingering drain) | drained bytes past 8 MiB → socket destroyed |
| Wrong body kind | multipart to a form/raw/no-body route; non-form type to a form route; non-multipart to a multipart route | 415 before reading | malformed multipart → 400 |
| Backup | file records migrations, one pending | `BACKUP_DIR/kettlebird-<UTC yyyymmddThhmmss>.sqlite` (0600, rollback-journal mode, integrity ok, earlier migrations only) written before applying | backup fails → `backup.failed` (codes only), nothing applied, exit 1; fresh file or nothing pending → no copy |
| Newer file | `schema_migrations` holds a name the code lacks | `migration.unknown {names}`, exit 1, no backup, no listen | CLI `init`/`seed:dev` refuse the same way |
| File modes | DATA_FILE, BACKUP_DIR or `--env-file` file with `mode & 0o044` | one `file.readable_by_others {what, mode}` warn each (`what` = `DATA_FILE`/`BACKUP_DIR`/`settings file`, never the path); still starts | missing BACKUP_DIR skipped |
| SIGTERM | requests served, no flush yet | listener closes, in-flight finish (≤ 10 s), timing flushed, jobs stopped, db closed, exit 0; counts in `request_timings` after restart | flush throw → `timing.flush_failed`, shutdown continues, exit 0 |

</intent-contract>

## Code Map

- `src/web/kernel/server.ts` -- `createRequestHandler` (L83–137): insert guards, timing, body reading, cookies, new response kinds; `send`/`sendFile` stay the only writers; `listen` (graceful close + in-flight `Connection: close`) unchanged.
- `src/web/kernel/router.ts` -- `RouteOptions`, `RouteRequest`, `add`; HEAD-serves-GET and specificity logic unchanged. `requestPath` is reused for the path.
- `src/web/kernel/respond.ts`, `index.ts` -- add response kinds and re-exports.
- `src/web/kernel/html.ts` -- read-only (in review scope).
- `src/web/system/index.ts`, `photos.ts` -- add `/health`; photos' own CSP header must win over the kernel default.
- `src/db/migrate.ts` (L41–69) -- becomes async; status read, unknown refusal, backup hook before the per-migration `tx` loop; keep the in-transaction re-check.
- `src/app.ts`, `src/main.ts` (boot order L19–91, `stop` L72–88), `src/cli.ts` (`withMigratedDb` L23–42, `main` L114–124).
- `src/settings.ts` -- read every key up front (L45–49 pattern); `settings.example.env` changes in the same commit.
- `src/lib/clock.ts` -- `Clock` gains `monotonicMs()`; `src/lib/log.ts` `errorCodeFields` reused for codes-only logging.
- `test/harness.ts` -- `startTestApp` (L72–106), `spawnStore` (L177), `runCli`.
- Fallout: `test/http/e01-errors.test.ts` (POST `/` 405 test needs `Sec-Fetch-Site: same-origin`; raw `Host: 127.0.0.1` needs the port), `test/http/e01-boot.test.ts` (dev stores fetched at `127.0.0.1` → `localhost`; production `runCli` envs need `PUBLIC_ORIGIN`, `BACKUP_DIR`), `src/web/kernel/server.test.ts`, `static.test.ts` (new handler options; origin known only after listen), `src/db/migrate.test.ts`, `src/catalog/catalog.test.ts`, `src/store/settings.test.ts`, `src/db/open.test.ts` (async `migrate`), `src/settings.test.ts` (key-set test passes the new required keys), `test/e01-gate.test.ts` (boundary scan).
- Checked here (Node 26.1.0): `fetch` silently drops a `Host` header (use `node:http` for foreign Hosts) but sends `Sec-Fetch-Site`/`Origin`; `fetch('http://localhost:<p>')` reaches a 127.0.0.1-only server; `node:sqlite` `backup(db, path)` → Promise<pages>, copy keeps WAL mode (opening it makes `-wal`/`-shm`), errors carry `errcode` 14 for a missing folder; `db.isOpen` exists, a closed db throws `ERR_INVALID_STATE`; `new Request(url, {method:'POST', headers:{'content-type': ct}, body}).formData()` parses files and throws `TypeError` on garbage or no boundary; a 413 with `Connection: close` while the client still uploads loses the response to EPIPE/ECONNRESET in most runs, while 413 without it plus discarding the rest (cap 8 MiB) delivered 413 in 80/80 runs (fetch buffer/stream, `node:http` CL/chunked, 70 KB–20 MB); a 1 MiB cap was flaky.

## Tasks & Acceptance

**Execution:**
- [x] `src/settings.ts`, `settings.example.env` (+ `settings.test.ts`) -- per Design Notes (Settings) -- AC 7, 9, 12, 13.
- [x] `src/lib/clock.ts` -- `Clock { now(): Date; monotonicMs(): number }`; `systemClock.monotonicMs = () => performance.now()`; update clock literals in tests.
- [x] `src/db/migrations/0005-ops-request-timings.sql` -- per Design Notes (Timing) -- AC 3.
- [x] `src/db/migrate.ts`, `index.ts` (+ `migrate.test.ts`) -- per Design Notes (Upgrade). Tests: unknown name refused before anything (no backup call, nothing applied, `migration.unknown` names it); backup called once, before the first pending migration, only when the file already records one; fresh file and nothing-pending never call it; backup throw → nothing applied; existing tests made async -- AC 6, 7.
- [x] `src/ops/index.ts`, `jobs.ts`, `timing.ts`, `backup.ts`, `health.ts`, `file-modes.ts` (+ `jobs.test.ts`, `timing.test.ts`, `backup.test.ts`, `file-modes.test.ts`) -- per Design Notes. Tests: runner with a fake clock (no start before its turn; still-running job not restarted at its next turn; throwing job logs `job.failed` with the error's code and not its message, runs again next turn; `stop()` waits for a running job); bucket choice at each edge; flush upserts and clears, a failed flush keeps counts; p95 reader; backup name from the clock, integrity, single file, 0600, refuses an existing name, no `.partial` left; file modes -- AC 3, 5, 6, 7.
- [x] `src/web/kernel/server.ts`, `router.ts`, `respond.ts`, `body.ts`, `cookies.ts`, `guards.ts`, `index.ts` (+ unit tests `cookies.test.ts`, `body.test.ts`, updated `server.test.ts`, `static.test.ts`, `router.test.ts`) -- per Design Notes (Kernel) -- AC 2, 8–13.
- [x] `src/web/system/health.ts`, `index.ts` -- `GET /health` label `system` per Design Notes -- AC 1.
- [x] `src/app.ts` -- `createApp({db, clock, log, settings})` → `{router, handler, jobs, flushTiming}`: creates `createRequestTimings({clock})` and `createJobRunner({clock, log})`, registers job `timing.flush` (every 3 600 000 ms) and routes, passes kernel options (`clock`, `publicOrigin`, `trustProxy`, `recordTiming`) -- AC 2–5.
- [x] `src/main.ts` -- boot: settings → open → `file.readable_by_others` warnings (DATA_FILE, BACKUP_DIR, each `--env-file`/`--env-file-if-exists` path from `process.execArgv`) → `await migrate(… takeBackup: () => backup(db, {dir: backupDir, clock, log}))` → store-settings gate → createApp → listen → `jobs.start()`. Stop: `server.close({graceMs: 10_000})` → `flushTiming()` (throw → `timing.flush_failed` codes) → `await jobs.stop()` → `db.close()` → `server.stopped` → exit 0 -- AC 4, 6, 7.
- [x] `src/cli.ts` -- `withMigratedDb` and `main` async; `migrate` with the same `takeBackup`; `process.exitCode = await main(…)` -- AC 6, 7.
- [x] `test/harness.ts` -- per Design Notes (Harness).
- [x] `test/http/e01-ops.test.ts` -- AC 1, 2, 3, 5 through `startTestApp`; AC 3 per Design Notes (Measurement); AC 5 through the app: close the db, advance to the flush turn, `tick()` logs `job.failed` with `code` and no message, then the next turn runs it again.
- [x] `test/http/e01-guards.test.ts` -- AC 8, 9, 10, 11 through `startTestApp` (+ `app.request` for Host and streamed bodies), each refusal also proving the test route never ran; AC 9's development half via a spawned dev store with no `PUBLIC_ORIGIN` (`http://localhost:<PORT>/` 200, Host `127.0.0.1:<PORT>` 421).
- [x] `test/http/e01-helpers.test.ts` -- AC 12, 13 through test routes (query, cookies in, form, multipart with a file compared by sha256, raw bytes, Set-Cookie strings on http and https origins incl. Path=/admin, 30 days and delete, 303 + Location, client IP with and without `TRUST_PROXY`).
- [x] `test/http/e01-upgrade.test.ts` -- process tests: AC 6 (earlier-version file built by migrating with a temp dir holding every migration but the newest, seeded products and settings; spawned `src/main.ts` writes the copy before `migration.applied`; copy checked read-only; restart writes no copy; fresh file writes no copy), AC 7 (`9999-ops-from-the-future.sql` recorded → exit ≠ 0, log names it, no listen, port refused, no backup; loose modes via `node --env-file=<0644 file>` → three warnings, still listens; 0600/0700 → none; `init` and `seed:dev` also refuse the newer file), AC 4 (requests, SIGTERM with an idle keep-alive connection open → exit 0 within 10 s, log order `server.stopping` → `server.stopped`, port refused, stdout has `request` lines, restart then read file: `shop` counts equal the requests made).
- [x] `test/http/e01-errors.test.ts`, `test/http/e01-boot.test.ts`, `test/e01-gate.test.ts` -- fallout listed in Code Map; gate: `ops/` joins the never-imports-`web/` scan, `src/ops/jobs.ts` imports only `../lib/`.

**Acceptance Criteria:**
- Given a fresh checkout, when `npm ci` then `npm run check` run, then `tsc` exits 0 and every test passes, with no browser, network or settings file.
- Given each of the story's ACs 1–13, when `npm run check` runs, then at least one passing test named `story 1.3 AC n: …` proves it at its outermost surface: the HTTP response or the spawned process, and for AC 5 the job runner driven by a fake clock (plus the app's `timing.flush` job failing on a closed db and running again at its next turn).
- Given a store started with `APP_ENV=development PUBLIC_ORIGIN=https://shop.example PORT=<free> node src/main.ts` on a temp data file, when the AD-18 and AD-24 rules are replayed with `curl` (foreign Host, cross-site/same-site/no-header POST, same-origin POST, oversized form, headers on `/`, `/health`, `/static/shop.css`, a 404 and a photo), then each answer matches this plan and is recorded in Implementation Notes.

## Implementation Notes

- Built directly from this plan (no build skill) and committed as `c03c79e` (45 files). `npm run check`: tsc exit 0, 281 tests pass (206 before the new files; 193 at baseline), stable over 5 further `npm test` runs. The narrow loop over the four new HTTP files passes 36. Every story AC 1–13 has passing `story 1.3 AC n:` tests at the HTTP or process surface (AC 5 also through the runner with a fake clock). `tsc --noUnusedLocals --noUnusedParameters` is clean. `git status` shows no `var/`, env or backup files.
- Curl replay (third Acceptance Criterion), `APP_ENV=development PUBLIC_ORIGIN=https://shop.example PORT=39173 node src/main.ts` on a temp file after `init` and `seed:dev`, requests to `127.0.0.1:39173` with `Host: shop.example` unless noted:
  - boot: one `file.readable_by_others {what: DATA_FILE, mode: 0644}` warning (SQLite created the temp file 0644), then `server.listening`.
  - `Host: evil.example` → `421 Misdirected Request`, body `Misdirected Request`, with the four security headers; no `Host` override (`127.0.0.1:39173`) → 421; `Host: shop.example:443` → 200.
  - POST `/` with `Sec-Fetch-Site: cross-site` → 403; `same-site` → 403; no SFS and no Origin → 403; `Origin: https://evil.example` → 403; `Sec-Fetch-Site: same-origin` → 405 (no POST route on `/`); `Origin: https://shop.example` to `/nowhere` → 404.
  - Oversized form (70 002 bytes, same-origin) and oversized multipart to `/` → 405: the running store has no form or multipart route yet (E02/E03 add them), and routing precedes the body check; 413/415/400 are proven by `e01-guards` through test routes, declared and chunked.
  - `/`, `/health`, `/static/shop.css`, `/no-such-page` (404) and the 403 each carry `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Content-Security-Policy: default-src 'self'; img-src 'self' blob:; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'`, `Strict-Transport-Security: max-age=31536000`; `/health` also `Cache-Control: no-store`, `text/plain; charset=utf-8`.
  - `/photos/2-af5f3598.png` → 200 `image/png` with `Content-Security-Policy: default-src 'none'; sandbox` (only that one), nosniff, `Cache-Control: public, max-age=31536000, immutable`, plus HSTS and Referrer-Policy.
  - Each request logged one `request` line with the pattern (`/`, `/product/:slug`, `/photos/:file`, `/static/:name`, `/health`, or `(none)`/`system` for 421/403/404/405); no path or query in the log.
  - SIGTERM: `server.stopping` → `server.stopped`, exit 0; reading the file afterwards, `request_timings` held the shop and system counts of both runs (shop 6 = 3 + 3).
- Choices the plan left open, all additive:
  - `listen` creates the server with `requireHostHeader: false`, so a request with no Host reaches the kernel's 421 (Node would otherwise answer 400 itself); covered by the AC 9 test.
  - The 405 now goes through `sendText` (same body as before). Refusals happen in plan order, so a multipart POST to a path with only a GET route answers 405, not 415.
  - A route with no declared body still runs for a non-multipart body; the body is discarded, never handed over (`kernel:` test).
  - `respond.redirect` also refuses spaces and control characters in the location (header injection), besides `//` and `/\`.
  - Cookie parsing strips one pair of surrounding double quotes; a first duplicate whose value does not decode is skipped, so a later one can win.
  - `warnReadableByOthers` logs `mode` as an octal string (`"0644"`), skips missing paths, and logs `file.mode_unchecked` (codes only) for other stat errors.
  - `backup()` re-checks the target name just before the rename and removes the partial's `-wal`/`-shm`/`-journal` too; the thrown `backup failed` error carries the code fields.
  - The job runner skips missed turns instead of catching up, refuses duplicate names, non-positive or fractional intervals, and `add` after `start`.
  - `timing.record_failed` (codes only) when `recordTiming` throws; the response is unaffected.
  - `App` exports `timingFlushEveryMs`; ops defines its own `TimingLabel` union (ops never imports web/).
  - The kernel exports `contentSecurityPolicy`, the body limits, `requestQuery`, `RouteBody`, `CookieName`/`SetCookie`; the harness exports `createTestClock`, `sendRequest`, `listenWithOrigin`, `TestClock`, `TestRequest`/`TestResponse`.
  - Extra tests beyond the list: CLI `seed:dev` backs up an earlier file; a backup that cannot be written stops boot with exit 1 and nothing applied; a flush that fails at shutdown logs `timing.flush_failed` and still exits 0; a body under 8 MiB is discarded and the keep-alive connection serves the next request, past 8 MiB it is cut after the answer; gate: only `src/ops/` names `request_timings`.
- The migrate concurrency test was reshaped for async `migrate`: the second connection now applies the pending migrations inside the first one's `takeBackup`, which still proves the in-transaction re-check.
- AC 3 moves the real-following test clock to a Wednesday noon UTC before the 200 requests, so the hour and the week never straddle a boundary whenever the suite runs.

## Plan Change Log

## Review Triage Log

## Design Notes

**Settings** (all keys read up front): `PUBLIC_ORIGIN` → `publicOrigin` (`url.origin`): must parse, scheme `http:`/`https:`, no userinfo, path `/` only, no query/hash; required outside development; development default `http://localhost:<PORT>` (PORT 0 with no PUBLIC_ORIGIN → problem). `TRUST_PROXY` → `trustProxy`: unset/`''`/`0` false, `1` true, else problem. `BACKUP_DIR` → absolute `backupDir`: required outside development; development default `<dirname(dataFile)>/backups` (so `var/backups` for the default file). Export `envFileArgs(execArgv)` → paths given by `--env-file[=| ]` and `--env-file-if-exists[=| ]`.

**Upgrade**: `migrate(db, {clock, log, dir?, takeBackup: () => Promise<unknown>})` → `Promise<string[]>`: list/check files → create `schema_migrations` if absent → recorded names → unknown = recorded − files → `log.error('migration.unknown', {names})` and throw → pending = files − recorded → if pending and recorded both non-empty, `await takeBackup()` → apply as today. `takeBackup` is required so no caller can skip it; tests on fresh dbs pass one that throws.

**Backup** (`backup(db, {dir, clock, log})` → file name): `mkdirSync(dir, {recursive: true, mode: 0o700})`; name `kettlebird-${iso yyyymmddThhmmss UTC}.sqlite`; refuse if it exists; `node:sqlite` `backup(db, <name>.partial)`; open the partial, `PRAGMA journal_mode=DELETE`, `PRAGMA integrity_check` must be `ok`, close; `chmodSync 0o600`; rename to the name; `backup.written {file: name}`. Any failure: remove the partial, `log.error('backup.failed', errorCodeFields(e))`, throw a new `Error('backup failed')` with the code copied (its stack never carries the path).

**Timing**: `request_timings (hour_at TEXT NOT NULL CHECK (hour_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:00:00.000Z'), label TEXT NOT NULL CHECK (label IN ('shop','checkout','admin','system')), from_ms INTEGER NOT NULL CHECK (from_ms >= 0), count INTEGER NOT NULL CHECK (count > 0), PRIMARY KEY (hour_at, label, from_ms)) STRICT`. A bucket counts durations `from_ms ≤ d <` the next edge; `timingBucketEdges = [0, 25, 50, 100, 200, 300, 500, 800, 1500, 3000, 10000]` (last bucket open). `createRequestTimings({clock})` → `{record(label, ms), flush(db) → rows written, pendingCount()}`: `hour_at` = UTC hour of `clock.now()` at record time; flush upserts `count = count + excluded.count` in one `tx`, clears memory only after commit. `readTimingP95(db, {label, from, to})` → `{count, p95BelowMs}` (the upper edge of the bucket holding the ⌈0.95·count⌉-th duration, `Infinity` for the open bucket) or `undefined` when no rows; `hour_at` in `[from, to)`.

**Jobs** (`createJobRunner({clock, log, tickMs = 1000})`): `add({name, everyMs, run})` before `start()`; `start()` sets each first turn at `now + everyMs` and an unref'd `setInterval(() => void tick(), tickMs)`; `tick()` → Promise settling when the jobs it started settle: for each job whose turn has come, advance its turn past now in `everyMs` steps, then start it unless still running; `run` may be sync or async; a throw/rejection → `job.failed {job, code}` (`code` = the error's string `code`, else its `name`; plus `errcode`/`errstr` when present; never message or stack). `stop()` clears the interval and awaits running jobs.

**Health**: `checkHealth(db)` → `db.prepare('SELECT 1').get()` succeeds; any throw → false. Route answers `respond.text('ok', {headers: {'Cache-Control': 'no-store'}})` or `respond.text('unavailable', {status: 503, …})`.

**Kernel** -- order per request in `createRequestHandler({router, log, clock, pages, publicOrigin, trustProxy, recordTiming?})`:
1. `start = clock.monotonicMs()`; `res.setHeader` the security headers (always `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Content-Security-Policy: default-src 'self'; img-src 'self' blob:; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'`; HSTS `max-age=31536000` only when `publicOrigin` is https). Route headers passed to `writeHead` win case-insensitively, so photos keep their CSP.
2. Host: lowercased `Host` must equal the origin's `host`, or `hostname:<default port>` when the origin has none → else 421 `Misdirected Request`.
3. Method not GET/HEAD: allowed iff `Sec-Fetch-Site` is exactly `same-origin` or `none`, or it is absent and `Origin` equals `publicOrigin` → else 403 `Forbidden`.
4. Router match → 404 page / 405 as today.
5. Body by the route's declared kind (`RouteOptions.body?: 'form' | 'raw' | { multipart: { maxBytes } }`, refused on GET routes): media type `multipart/*` and the route not multipart → 415; form route needs `application/x-www-form-urlencoded`, multipart route `multipart/form-data` → else 415. Declared `Content-Length` over the limit → 413 at once; otherwise count bytes as they stream and stop at limit + 1 → 413. Limits: form 65 536, raw 1 048 576, multipart `maxBytes + 65 536`. Multipart parsed with `Request.formData()` (throw → 400). Plain-text bodies for 400/403/413/415/421.
6. Handler gets `RouteRequest {method, path, params, query: URLSearchParams, cookies: Readonly<Record<string,string>> (null prototype; first of a duplicate wins; undecodable skipped), clientIp: string, form(), rawBody(), multipart()}`; each body method throws unless the route declared that kind. `clientIp` is AD-24's `clientIp(req)`: with `trustProxy`, the last non-empty trimmed `X-Forwarded-For` entry, else `req.socket.remoteAddress`.
7. Responses: `respond.html(body, {status?, cookies?})`, `respond.text(body, {status?, headers?, cookies?})`, `respond.redirect(location, {cookies?})` → 303 + `Location` (a path starting `/` but not `//` or `/\`, or an absolute http(s) URL; else TypeError), `respond.notFound()`, `respond.file(…)`. `setCookie(name: 'kb_basket' | 'kb_owner', value, {path = '/', maxAgeSeconds?})` / `deleteCookie(name, {path = '/'})` → `name=<encodeURIComponent(value)>; Path=<path>[; Max-Age=<n>]; HttpOnly; SameSite=Lax[; Secure]` (delete: empty value, `Max-Age=0`); path must match `^/[A-Za-z0-9/_.-]*$`, max age a positive integer.
8. Any response sent while the request body is unread: no `Connection: close`; discard the rest (count bytes; past 8 MiB destroy the socket).
9. On `res` close: `log.info('request', {method, route, status, ms, label})` (`route`/`label` of the matched route, else `'(none)'`/`'system'`; `status` null if headers never went out; `ms` to 0.1) and `recordTiming?.(label, ms)` (a throw is caught).
`router.post(pattern, handler, options)` joins `get`/`add`.

**Harness**: `createTestClock({frozenAt?})` → `Clock & {advance(ms)}` (follows real time plus an offset unless frozen). `startTestApp({routes?, storeSettings?, publicOrigin?, trustProxy?, clock?})` uses a test clock, `BACKUP_DIR` in its temp folder, and listens first with a forwarding listener so the default `PUBLIC_ORIGIN` is `http://127.0.0.1:<port>`; returns also `clock`, `jobs`, `flushTiming`, `post(path, fields)` (form + `Sec-Fetch-Site: same-origin`), `request({method?, path, headers?, body?: string | Uint8Array | Uint8Array[] (chunked)})` over `node:http` with Host defaulting to the origin's host → `{status, headers, body}`; `close()` tolerates a db the test closed. `spawnStore(script, args, env, {nodeArgs?})`. Export a small `listenWithOrigin(build: (origin) => RequestListener)` for kernel unit tests.

**Measurement (AC 3)**: real-following clock; `seedDevCatalog`; 100 `GET /` and 100 product pages over the seeded visible slugs; advance the clock 1 h and `await app.jobs.tick()`; then `shop` rows sum to 200, every `from_ms` is an edge, every `hour_at` is an hour start, and `readTimingP95` over the week holding the clock's time gives `count` 200 and `p95BelowMs ≤ 300`; a row moved 8 days back is outside that week.

**Repetition**: the plain-text refusals share one `sendText` helper in `server.ts`; cookie rendering lives once in `cookies.ts`.

## Verification

**Commands:**
- `npm run check` -- expected: `tsc` exits 0, then `node --test` reports 0 failures.
- `node --test test/http/e01-ops.test.ts test/http/e01-guards.test.ts test/http/e01-helpers.test.ts test/http/e01-upgrade.test.ts` -- expected: 0 failures (narrow loop).
- `git status --short` -- expected: no `var/`, `node_modules/`, `*.env` (other than `settings.example.env`) or backup files listed.

**Manual checks (if no CLI):**
- The curl replay in the third Acceptance Criterion (`npm run dev` hits EMFILE from `--watch` in this sandbox, so run `node src/main.ts` with the same env); record each status and header line in Implementation Notes.
