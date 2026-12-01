// GET /health for the external uptime check (AD-23): `ok` when the data file
// answers a query, 503 otherwise; no data, no sign-in, never cached.

import type { Db } from '../../db/index.ts';
import { checkHealth } from '../../ops/index.ts';
import type { Router } from '../kernel/index.ts';
import { respond } from '../kernel/index.ts';

const headers = { 'Cache-Control': 'no-store' };

export function registerHealthRoute(router: Router, { db }: { db: Db }): void {
  router.get(
    '/health',
    () => (checkHealth(db) ? respond.text('ok', { headers }) : respond.text('unavailable', { status: 503, headers })),
    { label: 'system' },
  );
}
