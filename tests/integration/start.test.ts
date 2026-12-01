// Spec app-runtime, through the real start command: Start with one command;
// Open only on this computer by default; Stop cleanly; One data file (no side
// files after stop); First start; Bad seed file; Data file version.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BAD_SEEDS, OPEN_LINE, freePort, runStore, tempDir } from '../helpers.ts';

test('the store prints the open line, and that address shows the catalog', async (t) => {
  const dir = tempDir(t);
  const store = runStore(t, { KETTLEBIRD_DB: path.join(dir, 'kettlebird.db') });
  const [, port] = await store.waitFor(OPEN_LINE);
  assert.match(store.stdout(), /First start: made a new data file/);
  const res = await fetch(`http://localhost:${port}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<h1>Kettlebird<\/h1>/);
});

test('PORT changes the port', async (t) => {
  const port = await freePort();
  const store = runStore(t, { PORT: String(port), KETTLEBIRD_DB: path.join(tempDir(t), 'k.db') });
  await store.waitFor(new RegExp(`Kettlebird is open at http://localhost:${port}\\b`));
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
});

test('a busy port stops the start with a message that names the port', async (t) => {
  const blocker = net.createServer();
  await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  t.after(() => blocker.close());
  const port = (blocker.address() as net.AddressInfo).port;

  const store = runStore(t, { PORT: String(port), KETTLEBIRD_DB: path.join(tempDir(t), 'k.db') });
  const { code } = await store.exited;
  assert.equal(code, 1);
  assert.match(store.stderr(), new RegExp(`Port ${port} is already in use`));
  assert.match(store.stderr(), /PORT=\d+ npm start/);
});

test('by default the store answers only on 127.0.0.1', async (t) => {
  const outside = Object.values(os.networkInterfaces())
    .flat()
    .find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
  const store = runStore(t, { KETTLEBIRD_DB: path.join(tempDir(t), 'k.db') });
  const [, port] = await store.waitFor(OPEN_LINE);
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
  if (!outside) {
    t.skip('this machine has no network address other than loopback');
    return;
  }
  // Control: a server on all addresses must be reachable at `outside`. If not,
  // something else (a firewall, a sandbox) blocks it, and the check means nothing.
  const control = net.createServer((socket) => socket.end());
  await new Promise<void>((resolve) => control.listen(0, '0.0.0.0', resolve));
  t.after(() => control.close());
  const reachable = await new Promise<boolean>((resolve) => {
    const socket = net.connect((control.address() as net.AddressInfo).port, outside);
    socket.setTimeout(2000, () => { socket.destroy(); resolve(false); });
    socket.on('connect', () => { socket.destroy(); resolve(true); });
    socket.on('error', () => resolve(false));
  });
  if (!reachable) {
    t.skip(`${outside} is not reachable from this test, so the check cannot run here`);
    return;
  }
  await assert.rejects(fetch(`http://${outside}:${port}/`, { signal: AbortSignal.timeout(3000) }));
});

test('Ctrl+C stops the store cleanly and leaves only the data file', async (t) => {
  const dataDir = path.join(tempDir(t), 'data');
  const store = runStore(t, { KETTLEBIRD_DB: path.join(dataDir, 'kettlebird.db') });
  const [, port] = await store.waitFor(OPEN_LINE);
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
  store.kill('SIGINT');
  const { code } = await store.exited;
  assert.equal(code, 0);
  assert.match(store.stdout(), /Kettlebird stopped/);
  assert.deepEqual(fs.readdirSync(dataDir), ['kettlebird.db']);
});

test('a bad seed stops the first start, names the product and field, and leaves no data file', async (t) => {
  const dir = tempDir(t);
  const store = runStore(t, {
    KETTLEBIRD_DB: path.join(dir, 'kettlebird.db'),
    KETTLEBIRD_SEED_DIR: path.join(BAD_SEEDS, 'unknown-kind'),
  });
  const { code } = await store.exited;
  assert.notEqual(code, 0);
  assert.match(store.stderr(), /"Matcha"/);
  assert.match(store.stderr(), /field "kind"/);
  assert.doesNotMatch(store.stderr(), /\n\s+at /, 'no stack trace for an owner error');
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a data file from a newer store stops the start and stays unchanged', async (t) => {
  const dir = tempDir(t);
  const dbPath = path.join(dir, 'kettlebird.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE probe (x); PRAGMA user_version = 99;');
  db.close();
  const before = crypto.createHash('sha256').update(fs.readFileSync(dbPath)).digest('hex');

  const store = runStore(t, { KETTLEBIRD_DB: dbPath });
  const { code } = await store.exited;
  assert.notEqual(code, 0);
  assert.match(store.stderr(), /newer version of the store/);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(dbPath)).digest('hex'), before);
  assert.deepEqual(fs.readdirSync(dir), ['kettlebird.db']);
});
