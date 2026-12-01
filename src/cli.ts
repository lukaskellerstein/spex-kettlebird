// Small tools for the shop owners. Run them with npm:
//   npm run user:add         add a person who can log in to the back office
//   npm run user:password    set a new password (for a forgotten one)
//   npm run backup           copy the whole database to backups/
//   npm run seed             add a few demo products (only into an empty store)

import { createInterface, type Interface } from "node:readline";
import { stdin, stdout } from "node:process";
import { join } from "node:path";
import { loadConfig } from "./config.ts";
import { backupTo, openDb, type Db } from "./db.ts";
import { createUser, listUsers, MIN_PASSWORD_LENGTH, setPassword } from "./auth.ts";
import { seedDemoProducts } from "./seed.ts";

// One line reader for the whole run. Its iterator keeps lines that arrive early,
// so piped input ("printf 'a\nb\n' | npm run ...") works too.
type Reader = { rl: Interface & { _writeToOutput?: (s: string) => void }; lines: AsyncIterator<string> };
let reader: Reader | null = null;

function getReader(): Reader {
  if (!reader) {
    const rl = createInterface({ input: stdin, output: stdout, terminal: stdin.isTTY === true });
    reader = { rl, lines: rl[Symbol.asyncIterator]() };
  }
  return reader;
}

async function readLine(): Promise<string> {
  const next = await getReader().lines.next();
  if (next.done) throw new Error("No more input.");
  return next.value;
}

async function ask(question: string): Promise<string> {
  stdout.write(question);
  return (await readLine()).trim();
}

/** Ask for a password without showing it on the screen. */
async function askHidden(question: string): Promise<string> {
  stdout.write(question);
  const { rl } = getReader();
  const write = rl._writeToOutput;
  if (stdin.isTTY) rl._writeToOutput = () => {};
  try {
    return await readLine();
  } finally {
    rl._writeToOutput = write;
    if (stdin.isTTY) stdout.write("\n");
  }
}

async function askNewPassword(): Promise<string> {
  for (;;) {
    const a = await askHidden(`Password (at least ${MIN_PASSWORD_LENGTH} characters): `);
    if (a.length < MIN_PASSWORD_LENGTH) {
      console.log("Too short. Try again.");
      continue;
    }
    const b = await askHidden("The same password again: ");
    if (a === b) return a;
    console.log("The two passwords are not the same. Try again.");
  }
}

async function addUser(db: Db, args: string[]): Promise<void> {
  const email = args[0] ?? (await ask("Email: "));
  const name = args[1] ?? (await ask("Name: "));
  if (!email.includes("@") || !name) throw new Error("Please give an email and a name.");
  const password = await askNewPassword();
  const user = await createUser(db, { email, name, password }, new Date());
  console.log(`Done. ${user.name} <${user.email}> can now log in at /admin.`);
  console.log(`People who can log in: ${listUsers(db).map((u) => u.email).join(", ")}`);
}

async function resetPassword(db: Db, args: string[]): Promise<void> {
  const email = (args[0] ?? (await ask("Email: "))).toLowerCase();
  if (!listUsers(db).some((u) => u.email === email)) throw new Error(`Nobody with the email ${email} can log in.`);
  const password = await askNewPassword();
  if (!(await setPassword(db, email, password))) throw new Error(`Nobody with the email ${email} can log in.`);
  console.log(`Done. The new password works now. ${email} is logged out everywhere.`);
}

function backup(db: Db, args: string[]): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const target = args[0] ?? join("backups", `kettlebird-${stamp}.db`);
  backupTo(db, target);
  console.log(`Done. Backup written to ${target}`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const config = loadConfig({ ...process.env, PAYMENT_PROVIDER: "fake", MAIL_TRANSPORT: "log", NODE_ENV: "development" });
  const db = openDb(config.databasePath);
  try {
    switch (command) {
      case "add-user":
        await addUser(db, args);
        break;
      case "set-password":
        await resetPassword(db, args);
        break;
      case "backup":
        backup(db, args);
        break;
      case "seed": {
        const n = seedDemoProducts(db, new Date());
        console.log(n > 0 ? `Done. Added ${n} demo products.` : "The store already has products. Nothing added.");
        break;
      }
      default:
        console.log("Commands: add-user [email] [name], set-password [email], backup [file], seed");
        process.exitCode = 1;
    }
  } finally {
    db.close();
    reader?.rl.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
