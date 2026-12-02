import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";

const port = Number(process.env.PORT ?? 3000);
const dbFile = process.env.KETTLEBIRD_DB ?? "data/kettlebird.db";

mkdirSync(dirname(dbFile), { recursive: true });
const server = createApp({ db: openDb(dbFile) });

server.listen(port, () => {
  console.log(`Kettlebird is running on http://localhost:${port}`);
});
