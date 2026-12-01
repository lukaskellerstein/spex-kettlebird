import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const scripts: Record<string, string> = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;

/** The text of one `## ` part of the README, by its title. */
function part(title: string): string {
  const at = readme.indexOf(`\n## ${title}\n`);
  assert.ok(at >= 0, `README has the part "${title}"`);
  const end = readme.indexOf('\n## ', at + 1);
  return readme.slice(at, end < 0 ? undefined : end);
}

test('every npm command in the README exists in package.json', () => {
  const commands = [...readme.matchAll(/\bnpm (start|test|run [\w:-]+)/g)].map((m) => m[1]!.replace(/^run /, ''));
  assert.ok(commands.length > 0);
  for (const name of commands) assert.ok(scripts[name], `npm script "${name}" exists`);
});

test('the README tells the owners how to install Node, start, add an account and set a new password', () => {
  assert.match(part('What you need'), /https:\/\/nodejs\.org/);
  assert.match(part('Start the store'), /npm start/);
  const account = part('Accounts and passwords');
  assert.match(account, /npm run account -- /);
  assert.match(account, /new password/);
});

test('the README tells the owners how to make a backup and restore one', () => {
  assert.match(part('Make a backup'), /Záloha/);
  const restore = part('Restore a backup');
  assert.match(restore, /Ctrl\+C/);
  assert.match(restore, /data\/kettlebird\.sqlite/);
  assert.match(restore, /npm start/);
});

test('the README says that the payment is a fake and that mail goes into the outbox folder', () => {
  const money = part('No real money yet');
  assert.match(money, /test payment/);
  assert.match(money, /data\/outbox/);
});

test('the README tells the owners how the shipping charge and the free-shipping limit work', () => {
  const settings = readme.slice(readme.indexOf('**Nastavení (settings).**'), readme.indexOf('**Záloha (backup).**'));
  assert.ok(settings.length > 0, 'README has the settings part');
  assert.match(settings, /shipping charge/);
  assert.match(settings, /free-shipping limit/);
  assert.match(settings, /1 000 Kč/);
  assert.match(settings, /empty/i);
  assert.match(part('Customers, basket and checkout'), /free-shipping limit/);
});
