// Adds an owner account, or sets a new password: `npm run account -- <email>`.
import { createInterface } from 'node:readline';
import { dataFile } from './config.ts';
import { openDb } from './db.ts';
import { accountCommand, type Terminal } from './account-command.ts';

/** Reads one line from a real terminal, and shows nothing of what is typed. */
function askHidden(prompt: string): Promise<string> {
  const input = process.stdin;
  process.stdout.write(prompt);
  input.setRawMode(true);
  input.setEncoding('utf8');
  input.resume();
  return new Promise((resolve) => {
    let typed = '';
    const end = (answer: string | undefined) => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write('\n');
      if (answer === undefined) process.exit(130);
      resolve(answer);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return end(typed);
        if (ch === '\u0003') return end(undefined);
        typed = ch === '\u007f' || ch === '\b' ? [...typed].slice(0, -1).join('') : typed + ch;
      }
    };
    input.on('data', onData);
  });
}

/** The terminal. With no real terminal (a pipe, for example), each answer is one line of the input. */
function terminal(): Terminal {
  const say = (text: string) => console.log(text);
  if (process.stdin.isTTY) return { ask: askHidden, say };
  const lines = createInterface({ input: process.stdin, terminal: false })[Symbol.asyncIterator]();
  return {
    say,
    ask: async (prompt) => {
      process.stdout.write(`${prompt}\n`);
      const next = await lines.next();
      return next.done ? '' : String(next.value);
    },
  };
}

const db = openDb(dataFile());
try {
  process.exitCode = await accountCommand(db, process.argv.slice(2), terminal());
} finally {
  db.close();
}
process.exit();
