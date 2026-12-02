import { migrations } from "@/db/migrations";

export interface Db {
  /** Run several statements (migrations only). */
  exec(sql: string): Promise<void>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

async function migrate(db: Db): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migration (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await db.query<{ id: string }>(`SELECT id FROM schema_migration`)).rows.map((r) => r.id));
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.tx(async (t) => {
      await t.exec(m.sql);
      await t.query(`INSERT INTO schema_migration (id) VALUES ($1)`, [m.id]);
    });
  }
}

/** Embedded Postgres (PGlite): in memory when dir is omitted, on disk otherwise. Used for dev and tests. */
export async function createEmbeddedDb(dir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = dir ? new PGlite(dir) : new PGlite();
  await pg.waitReady;
  type Conn = Pick<InstanceType<typeof PGlite>, "query" | "exec">;
  const wrap = (c: Conn): Omit<Db, "tx"> => ({
    query: async (sql, params) => {
      const r = await c.query(sql, params as unknown[]);
      return { rows: r.rows as never[] };
    },
    exec: async (sql) => {
      await c.exec(sql);
    },
  });
  const db: Db = {
    ...wrap(pg),
    tx: (fn) =>
      pg.transaction(async (t) => {
        const inner: Db = { ...wrap(t as unknown as Conn), tx: (f) => f(inner) };
        return fn(inner);
      }),
  } as Db;
  await migrate(db);
  return db;
}

async function createPostgresDb(url: string): Promise<Db> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url });
  const db: Db = {
    query: async (sql, params) => {
      const r = await pool.query(sql, params as unknown[]);
      return { rows: r.rows };
    },
    exec: async (sql) => {
      await pool.query(sql);
    },
    tx: async (fn) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const inner: Db = {
          query: async (sql, params) => ({ rows: (await c.query(sql, params as unknown[])).rows }),
          exec: async (sql) => {
            await c.query(sql);
          },
          tx: (f) => f(inner),
        };
        const out = await fn(inner);
        await c.query("COMMIT");
        return out;
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    },
  };
  await migrate(db);
  return db;
}

const g = globalThis as unknown as { __kbDb?: Promise<Db> };

/** The app database: managed Postgres when DATABASE_URL is set, else embedded on disk (dev). */
export function getDb(): Promise<Db> {
  if (!g.__kbDb) {
    const url = process.env.DATABASE_URL;
    g.__kbDb = url ? createPostgresDb(url) : createEmbeddedDb(process.env.PGLITE_DIR ?? "./data/pgdata");
  }
  return g.__kbDb;
}
