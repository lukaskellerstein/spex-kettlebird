/**
 * Mail goes through this one interface (spec 004, D1). The shop code asks a MailProvider and never
 * a concrete one. Only the local fake exists: it writes one file for each email and sends nothing.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Email = {
  to: string;
  subject: string;
  /** Plain text, English (spec 004, D2). */
  body: string;
};

export interface MailProvider {
  /** Send one email. Rejects when it could not be sent. */
  send(email: Email): Promise<void>;
}

/** A local fake: each email becomes one text file in `dir`. */
export function createFileMail(dir: string): MailProvider {
  let counter = 0;
  return {
    async send(email) {
      mkdirSync(dir, { recursive: true });
      counter += 1;
      const name = `${Date.now()}-${String(counter).padStart(4, "0")}.txt`;
      writeFileSync(join(dir, name), `To: ${email.to}\nSubject: ${email.subject}\n\n${email.body}\n`, "utf8");
    },
  };
}

/** The provider the app uses when none is given: the file fake, in the folder from the config. */
export function defaultMail(folder: string): MailProvider {
  return createFileMail(folder);
}
