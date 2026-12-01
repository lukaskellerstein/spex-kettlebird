import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.ts';
import { accountCommand, type Terminal } from '../src/account-command.ts';
import { checkPassword, findAccount, setAccount } from '../src/accounts.ts';
import { freshDataFile } from './helpers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

/** A terminal that types the given answers, one for each question, and keeps what the command says. */
function typing(...answers: string[]): Terminal & { out: string[] } {
  const out: string[] = [];
  return {
    out,
    ask: async (prompt) => {
      out.push(prompt);
      const next = answers.shift();
      if (next === undefined) throw new Error('no more answers');
      return next;
    },
    say: (text) => out.push(text),
  };
}

/** Runs `npm run account -- ...args` with a clean environment, and types `input` into it. */
function runAccount(file: string, args: string[], input: string): Promise<{ code: number | null; out: string }> {
  const child = spawn(process.execPath, ['src/account.ts', ...args], {
    cwd: root,
    env: { PATH: process.env.PATH ?? '', KETTLEBIRD_DATA: file },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (out += chunk));
  child.stdin.end(input);
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, out })));
}

test('npm run account runs src/account.ts', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.account, 'node src/account.ts');
});

test('the command adds an account for a new email', async () => {
  const db = openDb(':memory:');
  const term = typing('jemny-caj-o-pate', 'jemny-caj-o-pate');
  assert.equal(await accountCommand(db, ['Jana@Kettlebird.cz '], term), 0);

  const account = findAccount(db, 'jana@kettlebird.cz');
  assert.ok(account);
  assert.equal(await checkPassword('jemny-caj-o-pate', account.passwordHash), true);
  assert.equal(await checkPassword('jiny-caj-o-pate', account.passwordHash), false);
  assert.match(term.out.join('\n'), /přidán/i);
});

test('for an email that exists, the command sets a new password', async () => {
  const db = openDb(':memory:');
  await setAccount(db, 'petr@kettlebird.cz', 'stare-heslo-123');
  const term = typing('nove-heslo-456', 'nove-heslo-456');
  assert.equal(await accountCommand(db, ['petr@kettlebird.cz'], term), 0);

  assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 1);
  const account = findAccount(db, 'petr@kettlebird.cz');
  assert.ok(account);
  assert.equal(await checkPassword('nove-heslo-456', account.passwordHash), true);
  assert.equal(await checkPassword('stare-heslo-123', account.passwordHash), false);
  assert.match(term.out.join('\n'), /nové heslo/i);
});

test('a bad email, a short password, or two different passwords save nothing', async () => {
  const db = openDb(':memory:');
  assert.notEqual(await accountCommand(db, ['jana-kettlebird.cz'], typing('dost-dlouhe-heslo', 'dost-dlouhe-heslo')), 0);
  assert.notEqual(await accountCommand(db, ['jana@kettlebird.cz'], typing('kratke', 'kratke')), 0);
  assert.notEqual(await accountCommand(db, ['jana@kettlebird.cz'], typing('dost-dlouhe-heslo', 'jine-dlouhe-heslo')), 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 0);
});

test('the password is read from the terminal: a password in the arguments is refused', async () => {
  const db = openDb(':memory:');
  const term = typing('dost-dlouhe-heslo', 'dost-dlouhe-heslo');
  assert.notEqual(await accountCommand(db, ['jana@kettlebird.cz', 'dost-dlouhe-heslo'], term), 0);
  assert.notEqual(await accountCommand(db, [], term), 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 0);
  assert.match(term.out.join('\n'), /npm run account -- <e-mail>/);
});

test('npm run account reads the password from its input, and the data file keeps no plain password', async () => {
  const file = freshDataFile();
  const password = 'Heslo-pro-Kettlebird-1';

  const added = await runAccount(file, ['jana@kettlebird.cz'], `${password}\n${password}\n`);
  assert.equal(added.code, 0, added.out);
  assert.doesNotMatch(added.out, new RegExp(password));

  const changed = await runAccount(file, ['jana@kettlebird.cz'], 'Druhe-heslo-pro-Kettlebird\nDruhe-heslo-pro-Kettlebird\n');
  assert.equal(changed.code, 0, changed.out);

  const refused = await runAccount(file, ['petr@kettlebird.cz', password], '');
  assert.notEqual(refused.code, 0);

  const bytes = readFileSync(file);
  assert.equal(bytes.includes(password), false);
  assert.equal(bytes.includes('Druhe-heslo-pro-Kettlebird'), false);

  const db = openDb(file);
  const rows = db.prepare('SELECT email, password_hash FROM accounts').all();
  db.close();
  assert.deepEqual(
    rows.map((r) => r.email),
    ['jana@kettlebird.cz'],
  );
  assert.match(String(rows[0]?.password_hash), /^scrypt\$/);
  assert.equal(await checkPassword('Druhe-heslo-pro-Kettlebird', String(rows[0]?.password_hash)), true);
});

test('each hash has its own salt: one password gives two different hashes', async () => {
  const db = openDb(':memory:');
  await setAccount(db, 'jana@kettlebird.cz', 'stejne-heslo-123');
  await setAccount(db, 'petr@kettlebird.cz', 'stejne-heslo-123');
  const [a, b] = db.prepare('SELECT password_hash FROM accounts ORDER BY id').all();
  assert.notEqual(a?.password_hash, b?.password_hash);
  assert.doesNotMatch(String(a?.password_hash), /stejne-heslo/);
});
