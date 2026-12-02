import { config } from "./config.ts";
import { openDb } from "./db.ts";
import { defaultMail } from "./mail.ts";
import { sendPending } from "./outbox.ts";

/** Send the emails that are still waiting: `npm run send-mail`. */
const db = openDb(process.env.KETTLEBIRD_DB ?? "data/kettlebird.db");
const { sent, failed } = await sendPending(db, defaultMail(config.mailFolder));
console.log(`${sent} sent, ${failed} still waiting`);
process.exit(failed > 0 ? 1 : 0);
