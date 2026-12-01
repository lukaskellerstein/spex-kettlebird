import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { setAccount } from '../src/accounts.ts';
import { clearFailures, isBlocked, recordFailure } from '../src/sign-in-limit.ts';
import { t } from '../src/texts.ts';
import { serve, signIn, Visitor } from './helpers.ts';

const MINUTE = 60 * 1000;
const PASSWORD = 'Heslo-pro-testy-123';

test('5 wrong passwords for one email in 15 minutes stop sign-in for that email for 15 minutes', () => {
  const db = openDb(':memory:');
  const t0 = 1_800_000_000_000;
  for (const minute of [0, 1, 2, 3]) assert.equal(recordFailure(db, 'jana@kettlebird.cz', t0 + minute * MINUTE), false);
  assert.equal(isBlocked(db, 'jana@kettlebird.cz', t0 + 4 * MINUTE), false, '4 wrong passwords do not stop it');

  assert.equal(recordFailure(db, 'Jana@Kettlebird.cz ', t0 + 14 * MINUTE), true, 'the 5th in 15 minutes stops it');
  const blockedAt = t0 + 14 * MINUTE;
  assert.equal(isBlocked(db, 'jana@kettlebird.cz', blockedAt + 15 * MINUTE - 1), true);
  assert.equal(isBlocked(db, 'petr@kettlebird.cz', blockedAt), false, 'only for that email');
  assert.equal(isBlocked(db, 'jana@kettlebird.cz', blockedAt + 15 * MINUTE), false, 'after 15 minutes it works again');
});

test('wrong passwords spread over more than 15 minutes do not stop sign-in', () => {
  const db = openDb(':memory:');
  const t0 = 1_800_000_000_000;
  for (const minute of [0, 4, 8, 12, 16, 20, 24]) {
    assert.equal(recordFailure(db, 'jana@kettlebird.cz', t0 + minute * MINUTE), false, `minute ${minute}`);
  }
  assert.equal(isBlocked(db, 'jana@kettlebird.cz', t0 + 25 * MINUTE), false);
});

test('a right password clears the count', () => {
  const db = openDb(':memory:');
  const t0 = 1_800_000_000_000;
  for (const minute of [0, 1, 2, 3]) recordFailure(db, 'jana@kettlebird.cz', t0 + minute * MINUTE);
  clearFailures(db, 'jana@kettlebird.cz');
  assert.equal(recordFailure(db, 'jana@kettlebird.cz', t0 + 4 * MINUTE), false);
});

test('after 5 wrong passwords the right one is refused too, and works again after the 15 minutes', async () => {
  const db = openDb(':memory:');
  await setAccount(db, 'jana@kettlebird.cz', PASSWORD);
  const { url, close } = await serve(db);
  try {
    for (let i = 1; i <= 4; i++) {
      assert.equal((await signIn(new Visitor(url), 'jana@kettlebird.cz', `spatne-heslo-${i}`)).status, 401);
    }
    const fifth = await signIn(new Visitor(url), 'jana@kettlebird.cz', 'spatne-heslo-5');
    assert.equal(fifth.status, 429);

    const right = await signIn(new Visitor(url), 'jana@kettlebird.cz', PASSWORD);
    assert.equal(right.status, 429, 'stopped, also with the right password');
    assert.ok((await right.text()).includes(t.admin.signInBlocked));
    assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get()?.n, 0);

    // The 15 minutes are over.
    db.prepare('UPDATE sign_in_blocks SET until = ?').run(Date.now() - 1);
    assert.equal((await signIn(new Visitor(url), 'jana@kettlebird.cz', PASSWORD)).status, 303);
  } finally {
    await close();
  }
});

test('the stop message is the same for an email with no account: it does not say if the email exists', async () => {
  const db = openDb(':memory:');
  await setAccount(db, 'jana@kettlebird.cz', PASSWORD);
  const { url, close } = await serve(db);
  try {
    const messages: string[] = [];
    for (const email of ['jana@kettlebird.cz', 'nikdo@kettlebird.cz']) {
      for (let i = 1; i <= 5; i++) await signIn(new Visitor(url), email, `spatne-heslo-${i}`);
      const res = await signIn(new Visitor(url), email, PASSWORD);
      assert.equal(res.status, 429, email);
      messages.push((await res.text()).match(/<p class="notice">([\s\S]*?)<\/p>/)?.[1] ?? '');
    }
    assert.equal(messages[0], t.admin.signInBlocked);
    assert.equal(messages[1], messages[0]);
    assert.doesNotMatch(messages[0]!, /jana|nikdo|účet|neexist/i);
  } finally {
    await close();
  }
});
