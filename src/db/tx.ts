import type { Db } from './open.ts';

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

// Runs fn in a transaction (AD-6): BEGIN IMMEDIATE at the top level, a savepoint
// inside an open transaction. A throw rolls back only this level's writes.
// fn must be synchronous: tsc rejects a callback that returns a Promise, and at
// runtime a returned thenable rolls back and throws a TypeError.
export function tx<T>(db: Db, fn: () => T & (T extends PromiseLike<unknown> ? never : unknown)): T {
  const nested = db.isTransaction;
  db.exec(nested ? 'SAVEPOINT kb_tx' : 'BEGIN IMMEDIATE');
  try {
    const result = fn();
    if (isThenable(result)) {
      // Keep the callback's own rejection from surfacing as an unhandled one;
      // the TypeError below reports the bug.
      Promise.resolve(result).catch(() => {});
      throw new TypeError('tx callback returned a Promise');
    }
    db.exec(nested ? 'RELEASE kb_tx' : 'COMMIT');
    return result;
  } catch (error) {
    // Reusing one savepoint name is safe: ROLLBACK TO and RELEASE act on the innermost match.
    if (db.isTransaction) {
      if (nested) {
        db.exec('ROLLBACK TO kb_tx');
        db.exec('RELEASE kb_tx');
      } else {
        db.exec('ROLLBACK');
      }
    }
    throw error;
  }
}
