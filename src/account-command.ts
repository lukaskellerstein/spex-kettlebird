import type { DatabaseSync } from 'node:sqlite';
import { isEmail, MIN_PASSWORD, normalEmail, setAccount } from './accounts.ts';
import { t } from './texts.ts';

/** What the command needs from the terminal. `ask` reads one answer, and does not show it. */
export type Terminal = { ask: (prompt: string) => Promise<string>; say: (text: string) => void };

/**
 * `npm run account -- <email>`: adds an account, or sets a new password for one that exists
 * (spec 003, A1). The password comes from the terminal, twice, never from the arguments.
 * Returns the exit code.
 */
export async function accountCommand(db: DatabaseSync, args: string[], term: Terminal): Promise<number> {
  const a = t.account;
  if (args.length !== 1) {
    term.say(args.length > 1 ? a.noPasswordInArgs : a.usage);
    return 2;
  }
  const email = normalEmail(args[0]!);
  if (!isEmail(email)) {
    term.say(a.badEmail(email));
    return 1;
  }
  const password = await term.ask(a.askPassword(email));
  if ([...password].length < MIN_PASSWORD) {
    term.say(a.tooShort(MIN_PASSWORD));
    return 1;
  }
  if ((await term.ask(a.askAgain)) !== password) {
    term.say(a.notSame);
    return 1;
  }
  const result = await setAccount(db, email, password);
  term.say(result === 'added' ? a.added(email) : a.changed(email));
  return 0;
}
