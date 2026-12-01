import type { Db } from '../db/index.ts';

// Whether the data file answers a query (AD-23's /health); never throws.
export function checkHealth(db: Db): boolean {
  try {
    db.prepare('SELECT 1').get();
    return true;
  } catch {
    return false;
  }
}
