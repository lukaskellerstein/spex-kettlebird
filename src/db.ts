import { DatabaseSync } from "node:sqlite";

/** Open the SQLite database. Use ":memory:" in tests. */
export function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  return db;
}
