import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { openDb } from "./db.ts";
import { defaultMail } from "./mail.ts";
import { sendPending } from "./outbox.ts";

const port = Number(process.env.PORT ?? 3000);
const dbFile = process.env.KETTLEBIRD_DB ?? "data/kettlebird.db";

mkdirSync(dirname(dbFile), { recursive: true });
const db = openDb(dbFile);
const mail = defaultMail(config.mailFolder);
const server = createApp({ db, mail });

// Emails that failed to send are tried again every minute, and once at start (spec 004, A4).
const retry = () => void sendPending(db, mail).catch((err) => console.error("mail queue failed", err));
retry();
setInterval(retry, config.mailRetryMs).unref();

server.listen(port, () => {
  console.log(`Kettlebird is running on http://localhost:${port}`);
});
