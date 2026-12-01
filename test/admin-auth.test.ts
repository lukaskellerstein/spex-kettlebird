import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { setAccount } from '../src/accounts.ts';
import { SESSION_COOKIE } from '../src/sessions.ts';
import { t } from '../src/texts.ts';
import { csrfOf, owner, serve, signIn, Visitor } from './helpers.ts';

const PASSWORD = 'Heslo-pro-testy-123';
const DAY = 24 * 60 * 60 * 1000;

async function app() {
  const db = openDb(':memory:');
  const server = await serve(db);
  return { db, ...server };
}

function sessionCount(db: ReturnType<typeof openDb>): number {
  return Number(db.prepare('SELECT count(*) AS n FROM sessions').get()?.n);
}

test('there is no sign-up page: the sign-in page takes only email and password', async () => {
  const { db, url, close } = await app();
  try {
    const visitor = new Visitor(url);
    const page = await visitor.page('/admin/sign-in');
    const inputs = [...page.matchAll(/<input[^>]*name="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(inputs.sort(), ['csrf', 'email', 'password']);
    assert.match(page, /type="password"/);
    assert.doesNotMatch(page, /registr|sign-up|signup/i);

    for (const path of ['/admin/sign-up', '/admin/register', '/admin/accounts']) {
      const res = await visitor.post(path, { email: 'cizi@example.cz', password: PASSWORD });
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get('location'), '/admin/sign-in', path);
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get()?.n, 0);
  } finally {
    await close();
  }
});

test('the right email and password sign in, with an HttpOnly SameSite=Strict cookie', async () => {
  const { db, url, close } = await app();
  try {
    await setAccount(db, 'jana@kettlebird.cz', PASSWORD);
    const visitor = new Visitor(url);
    const res = await signIn(visitor, ' Jana@Kettlebird.cz', PASSWORD);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin');

    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    assert.ok(cookie, 'a session cookie');
    assert.match(cookie, /; HttpOnly/);
    assert.match(cookie, /; SameSite=Strict/);
    assert.match(cookie, /; Path=\/admin/);

    const home = await visitor.get('/admin');
    assert.equal(home.status, 200);
    assert.match(await home.text(), new RegExp(t.admin.signOut));
    assert.equal(sessionCount(db), 1);
  } finally {
    await close();
  }
});

test('a wrong email and a wrong password show the same message', async () => {
  const { db, url, close } = await app();
  try {
    await setAccount(db, 'jana@kettlebird.cz', PASSWORD);
    const wrongPassword = await signIn(new Visitor(url), 'jana@kettlebird.cz', 'spatne-heslo-123');
    const wrongEmail = await signIn(new Visitor(url), 'nikdo@kettlebird.cz', PASSWORD);
    assert.equal(wrongPassword.status, 401);
    assert.equal(wrongEmail.status, 401);

    const message = (html: string) => html.match(/<p class="notice">([\s\S]*?)<\/p>/)?.[1];
    const a = await wrongPassword.text();
    const b = await wrongEmail.text();
    assert.equal(message(a), t.admin.signInWrong);
    assert.equal(message(b), t.admin.signInWrong);
    assert.equal(sessionCount(db), 0);
  } finally {
    await close();
  }
});

test('every /admin page and action, except sign-in, sends a visitor who is not signed in to sign-in', async () => {
  const { url, close } = await app();
  try {
    const stranger = new Visitor(url);
    const forged = new Visitor(url);
    forged.cookie = `${SESSION_COOKIE}=${'A'.repeat(43)}`;
    for (const visitor of [stranger, forged]) {
      for (const path of ['/admin', '/admin/', '/admin/products', '/admin/products/1', '/admin/no-such-page']) {
        const res = await visitor.get(path);
        assert.equal(res.status, 303, `GET ${path}`);
        assert.equal(res.headers.get('location'), '/admin/sign-in');
      }
      for (const path of ['/admin/sign-out', '/admin/products', '/admin/products/1', '/admin/products/1/hide']) {
        const res = await visitor.post(path, { csrf: 'x' });
        assert.equal(res.status, 303, `POST ${path}`);
        assert.equal(res.headers.get('location'), '/admin/sign-in');
      }
    }
    assert.equal((await stranger.get('/admin/sign-in')).status, 200);
  } finally {
    await close();
  }
});

test('sign-out ends the session: the old cookie no longer gets in', async () => {
  const { db, url, close } = await app();
  try {
    const visitor = await owner(db, url);
    const oldCookie = visitor.cookie;
    const home = await visitor.page('/admin');

    const res = await visitor.post('/admin/sign-out', { csrf: csrfOf(home) });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/sign-in');
    assert.equal(sessionCount(db), 0);
    assert.equal(visitor.jar.has(SESSION_COOKIE), false, 'the cookie is cleared');

    const replay = new Visitor(url);
    replay.cookie = oldCookie;
    const again = await replay.get('/admin');
    assert.equal(again.status, 303);
    assert.equal(again.headers.get('location'), '/admin/sign-in');
  } finally {
    await close();
  }
});

test('a session ends 7 days after its last use, and each use moves that time on', async () => {
  const { db, url, close } = await app();
  try {
    const visitor = await owner(db, url);
    db.prepare('UPDATE sessions SET last_used = ?').run(Date.now() - 6 * DAY);
    assert.equal((await visitor.get('/admin')).status, 200);
    const lastUsed = Number(db.prepare('SELECT last_used FROM sessions').get()?.last_used);
    assert.ok(Date.now() - lastUsed < 60_000, 'the use moved the time on');

    db.prepare('UPDATE sessions SET last_used = ?').run(Date.now() - 7 * DAY - 60_000);
    const res = await visitor.get('/admin');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/sign-in');
    assert.equal(sessionCount(db), 0);
  } finally {
    await close();
  }
});

test('a form with no CSRF token or a wrong one changes nothing', async () => {
  const { db, url, close } = await app();
  try {
    const visitor = await owner(db, url);
    for (const form of [{}, { csrf: 'wrong' }, { csrf: '' }] as Record<string, string>[]) {
      const res = await visitor.post('/admin/sign-out', form);
      assert.equal(res.status, 403);
      assert.equal(sessionCount(db), 1, 'still signed in');
    }
    assert.equal((await visitor.get('/admin')).status, 200);

    // The sign-in form has its own token too.
    await setAccount(db, 'petr@kettlebird.cz', PASSWORD);
    const other = new Visitor(url);
    await other.page('/admin/sign-in');
    const res = await other.post('/admin/sign-in', { csrf: 'wrong', email: 'petr@kettlebird.cz', password: PASSWORD });
    assert.equal(res.status, 403);
    assert.equal(sessionCount(db), 1);
  } finally {
    await close();
  }
});

test('the data file keeps no session token, only its hash', async () => {
  const { db, url, close } = await app();
  try {
    const visitor = await owner(db, url);
    const token = visitor.jar.get(SESSION_COOKIE);
    assert.ok(token);
    const row = db.prepare('SELECT id FROM sessions').get();
    assert.notEqual(row?.id, token);
    assert.doesNotMatch(String(row?.id), new RegExp(token));
  } finally {
    await close();
  }
});

test('a new password from the account command ends the sessions of that account', async () => {
  const { db, url, close } = await app();
  try {
    const visitor = await owner(db, url);
    await setAccount(db, 'jana@kettlebird.cz', 'Nove-heslo-pro-testy');
    assert.equal(sessionCount(db), 0);
    assert.equal((await visitor.get('/admin')).status, 303);
  } finally {
    await close();
  }
});
