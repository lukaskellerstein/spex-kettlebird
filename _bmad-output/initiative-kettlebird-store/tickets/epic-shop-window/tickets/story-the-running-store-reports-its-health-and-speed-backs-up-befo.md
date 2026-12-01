---
id: 3
type: story
title: "The running store reports its health and speed, backs up before upgrades and guards every request"
parent: epic-shop-window
covers: [R8, R9, R10, R11, R12]
after: [2]
refined: true
hitl: false
risk: high
---

# The running store reports its health and speed, backs up before upgrades and guards every request

## Description

This story serves the owners as the store's operators:

- their external uptime check gets `/health`;
- their weekly speed read gets request timing kept in the data file;
- an upgrade never touches the data file before a consistent copy of it exists, and code older than the file refuses to open it;
- the one kernel sends the security headers and refuses foreign hosts, cross-site posts and oversized bodies.

It also completes the request helpers that AD-3 lists, so E03 and E02 add routes rather than parsing, cookie or client-IP code.

## Requirements

1. **Health for the uptime check** (R10)
   **Given** a running store
   **When** anyone requests `GET /health` with no cookie
   **Then** it answers 200 with the plain text `ok` and no other data
   **And** when the data file cannot answer a query (the test closes the database), it answers 503

2. **One timing line per request** (R9)
   **Given** a running store
   **When** a shopper opens a product page whose URL carries a query string such as `?utm=x`
   **Then** stdout gets one JSON line with the time, the method, the route pattern (not the raw path or the query), the status, the milliseconds and the label `shop`
   **And** requests to `/health`, `/photos/…` and `/static/…` carry the label `system`
   **And** a request that matches no route logs a fixed pattern, never its raw path

3. **Shop speed can be read from the data file (OKR-3)** (R9)
   **Given** a seeded store
   **When** 200 requests are made to the listing and to product pages, and the timing flush job runs
   **Then** the timing records in the data file hold counts for the label `shop` that sum to 200, in fixed buckets whose edges include 100, 300 and 800 ms
   **And** each record names the hour it covers, so one week's p95 can be read from that week's records
   **And** the p95 read from those buckets is 300 ms or less (OKR-3 Good band)

4. **A clean shutdown keeps the timing** (R9)
   **Given** requests served since the last flush
   **When** the store gets SIGTERM
   **Then** it stops taking connections and finishes in-flight requests within 10 s
   **And** it then flushes the timing counts, stops its jobs, closes the data file and exits 0
   **And** after a restart, those counts are in the timing records

5. **Jobs never overlap and fail loudly** (R9)
   **Given** the job runner with a fake clock, and a job still running when its next turn comes
   **When** the clock reaches that turn
   **Then** the job does not start a second time
   **And** a job that throws logs an error code, never an adapter's message, and runs again at its next turn

6. **A copy before every upgrade** (R8)
   **Given** a data file that holds products and was migrated by an earlier version of the code, and code that brings one new migration
   **When** the store starts
   **Then** before applying the migration, the store writes `kettlebird-<UTC yyyymmddThhmmss>.sqlite` into `BACKUP_DIR` through SQLite's online backup
   **And** that copy passes `PRAGMA integrity_check`, holds the products, and records only the earlier migrations
   **And** a start with no pending migration, or on a brand-new file, writes no copy

7. **A newer data file is refused, and loose file modes are named** (R8)
   **Given** a data file that records a migration the code does not know
   **When** the store starts
   **Then** it exits with a non-zero code, its log names that migration, and it listens on no port
   **And** when the data file, `BACKUP_DIR`, or the settings file given with `--env-file` (when there is one) can be read by group or others, boot logs a warning naming each one, and still starts

8. **Security headers on https** (R11)
   **Given** `PUBLIC_ORIGIN` is an https origin
   **When** these are fetched with a matching Host: a shop page, `/health`, a `/static/` file, a 404 and a 403
   **Then** the response carries HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, and exactly the Content-Security-Policy that AD-24 gives, with `form-action 'self'` because no payment adapter exists yet
   **And** photo responses keep their own `default-src 'none'; sandbox` policy
   **And** when `PUBLIC_ORIGIN` is http (development), no HSTS header is sent

9. **A foreign Host is refused** (R11)
   **Given** `PUBLIC_ORIGIN` is `https://shop.example`
   **When** a request arrives with the Host `evil.example`
   **Then** the store answers 421 and runs no route
   **And** in development with `PORT=3001` and no `PUBLIC_ORIGIN`, `http://localhost:3001/` is served, not refused

10. **Cross-site unsafe requests are refused** (R11)
   **Given** a running store
   **When** a POST, PUT, PATCH or DELETE arrives in any of these forms:
   - with `Sec-Fetch-Site` set to `cross-site` or `same-site`;
   - with no `Sec-Fetch-Site` and an `Origin` other than `PUBLIC_ORIGIN`;
   - with neither header.

   **Then** the store answers 403 before any route runs
   **And** the request reaches routing when `Sec-Fetch-Site` is `same-origin` or `none`, or when that header is missing and `Origin` equals `PUBLIC_ORIGIN`; a path with no route then answers 404

11. **Oversized and unexpected bodies are refused** (R11, R12)
    **Given** routes that a test registers: one reads a URL-encoded form, one reads a raw body, and one is opened to multipart with a 2 MB cap (AD-21's photo cap)
    **When** a client streams more than the limit, whatever its `Content-Length` says: a form body over 64 KiB, a raw body over 1 MiB, or a multipart body over the cap plus overhead
    **Then** the store answers 413, and the route never sees the body
    **And** a multipart body sent to a route not opened to multipart is refused with a 4xx status before it is parsed

12. **Request and response helpers for the next epics** (R12)
    **Given** routes that a test registers
    **When** the requests carry a query string, cookies, a URL-encoded form, a multipart form with a file, or a raw body
    **Then** each route reads exactly what was sent, through the kernel's helpers
    **And** a cookie set through the kernel carries HttpOnly and SameSite=Lax, and also Secure when `PUBLIC_ORIGIN` is https
    **And** a cookie also takes the Path and lifetime it is given (for example Path=/admin, or 30 days), and the kernel can delete it
    **And** a redirect answers 303 with the Location it was given

13. **The client's address** (R12)
    **Given** a test route that reports the client address the kernel gives it
    **When** a request arrives with `X-Forwarded-For: 203.0.113.9, 198.51.100.7`
    **Then** with `TRUST_PROXY=1` the route sees `198.51.100.7`, the rightmost entry
    **And** without `TRUST_PROXY=1` it sees the socket's address

## Boundaries

- The shop pages and their stock marks from stories 1 and 2, and story 2's photo headers, must not change.
- These belong to E06: the owners' store health page (weekly p95, last backup time, failed emails, unfillable orders, unapplied payments, key mode), the daily backup job, Download backup, `restore`, the PID lock, and the owners' settings guide.
- The webhook route and its exact-match exemption from the origin check belong to E02. This story only offers the raw body and its 1 MiB limit.
- These belong to E03: the admin router, the owner guard, the session's form token, and AD-17's path rules.

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-shop-window/epic-shop-window.md, Requirements
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md (AD-3, AD-5, AD-15, AD-18, AD-20, AD-21, AD-22, AD-23, AD-24)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Structural seed and operations (Operational envelope)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Contract index

## Notes

- Assumption: in development, `PUBLIC_ORIGIN` defaults to `http://localhost` on the running `PORT`, so the Host check passes for `PORT=3001 npm run dev` (spine Commands).
- Assumption: the risk is high. These rules guard every later form, cookie and upgrade, so a gap here becomes a cross-site hole in E02 and E03, or a lost data file.
- Check beyond the criteria, because the risk is high: before closing, a reviewer starts `npm run dev` with an https `PUBLIC_ORIGIN` and replays the AD-18 and AD-24 rules one by one with `curl`, recording each response in the plan.
- From story 1.1 (2026-12-01): test/harness.ts startTestApp has no controllable clock yet (AD-25), add one for timing; refusing an unknown recorded migration and the pre-migration backup go in migrate() in src/db/migrate.ts, which reads schema_migrations before its per-migration transactions; every route already carries its timing label (route.label in createRequestHandler, src/web/kernel/server.ts); npm run cli hard-codes APP_ENV=development, so production CLI runs use node --env-file=<settings> src/cli.ts.
- From story 1.2 (2026-12-01): boot is settings, open, migrate, store-settings gate (store.settings_missing, exit 1), createApp, listen; cli.ts init and seed:dev also call migrate() through withMigratedDb, so a backup or unknown-migration refusal placed in migrate() covers them too; responses go out through send() and sendFile() (ETag/304) in src/web/kernel/server.ts, where security headers belong, but the photo route sets its own Content-Security-Policy (default-src 'none'; sandbox) through respond.file headers and must keep it; /photos/:file and /static/:name carry the label system, /product/:slug shop; startTestApp already runs init with testStoreSettings, and a spawned main.ts on a fresh file needs runCli(initArgs(), env) first (both in test/harness.ts).
