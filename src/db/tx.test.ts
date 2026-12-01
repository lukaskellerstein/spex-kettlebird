import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from './index.ts';
import { openDatabase, tx } from './index.ts';

function freshDb(): Db {
  const db = openDatabase(':memory:');
  db.exec('CREATE TABLE notes (label TEXT NOT NULL) STRICT');
  return db;
}

function insert(db: Db, label: string): void {
  db.prepare('INSERT INTO notes (label) VALUES (?)').run(label);
}

function labels(db: Db): string[] {
  return (db.prepare('SELECT label FROM notes ORDER BY rowid').all() as { label: string }[]).map((row) => row.label);
}

// Never called: it only has to type-check. tsc must reject a callback that
// returns a Promise, and `npm run typecheck` fails if this line stops erroring.
export function asyncCallbacksDoNotTypeCheck(db: Db): void {
  // @ts-expect-error a tx callback must not return a Promise (AD-6)
  tx(db, async () => {});
  // @ts-expect-error a tx callback must not return a Promise (AD-6)
  tx(db, () => Promise.resolve(1));
}

describe('tx', () => {
  test('AC 5: a nested write that throws rolls back only its own rows; the outer write keeps its rows', () => {
    const db = freshDb();
    tx(db, () => {
      insert(db, 'outer-before');
      assert.throws(
        () =>
          tx(db, () => {
            insert(db, 'inner');
            throw new Error('inner failed');
          }),
        /inner failed/,
      );
      insert(db, 'outer-after');
    });
    assert.deepEqual(labels(db), ['outer-before', 'outer-after']);
    assert.equal(db.isTransaction, false);
  });

  test('AC 5: a top-level write that throws keeps none of its rows, nested ones included', () => {
    const db = freshDb();
    assert.throws(
      () =>
        tx(db, () => {
          insert(db, 'outer');
          tx(db, () => insert(db, 'inner'));
          throw new Error('outer failed');
        }),
      /outer failed/,
    );
    assert.deepEqual(labels(db), []);
    assert.equal(db.isTransaction, false);
  });

  test('AC 5: nesting three deep rolls back only the level that threw', () => {
    const db = freshDb();
    tx(db, () => {
      insert(db, 'level-1');
      tx(db, () => {
        insert(db, 'level-2');
        try {
          tx(db, () => {
            insert(db, 'level-3');
            throw new Error('level 3 failed');
          });
        } catch {
          // the middle write goes on
        }
        insert(db, 'level-2-after');
      });
    });
    assert.deepEqual(labels(db), ['level-1', 'level-2', 'level-2-after']);
  });

  test('AC 5: a successful write commits and returns its value', () => {
    const db = freshDb();
    const result = tx(db, () => {
      insert(db, 'a');
      return tx(db, () => {
        insert(db, 'b');
        return 42;
      });
    });
    assert.equal(result, 42);
    assert.deepEqual(labels(db), ['a', 'b']);
  });

  test('AC 5: a callback that returns a Promise at runtime is rolled back with a TypeError', () => {
    const db = freshDb();
    const sneaky = (() => {
      insert(db, 'before-await');
      return Promise.resolve(1);
    }) as unknown as () => number;
    assert.throws(() => tx(db, sneaky), TypeError);
    assert.deepEqual(labels(db), []);
    assert.equal(db.isTransaction, false);

    const rejecting = (() => Promise.reject(new Error('async failure'))) as unknown as () => number;
    assert.throws(() => tx(db, rejecting), TypeError);

    tx(db, () => {
      insert(db, 'outer');
      assert.throws(() => tx(db, sneaky), TypeError);
    });
    assert.deepEqual(labels(db), ['outer']);
  });
});
