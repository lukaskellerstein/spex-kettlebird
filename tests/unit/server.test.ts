import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function listen(port = 0): Promise<Server> {
  const server = createServer();
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

async function freePort(): Promise<number> {
  const server = await listen();
  const { port } = server.address() as { port: number };
  server.close();
  await once(server, 'close');
  return port;
}

function startServer(port: number): { child: ChildProcess; stdout: () => string; stderr: () => string } {
  const child = spawn(process.execPath, ['src/server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      KETTLEBIRD_DATA_DIR: mkdtempSync(join(tmpdir(), 'kettlebird-')),
    },
  });
  let out = '';
  let err = '';
  child.stdout!.on('data', (chunk) => (out += chunk));
  child.stderr!.on('data', (chunk) => (err += chunk));
  return { child, stdout: () => out, stderr: () => err };
}

async function exitCode(child: ChildProcess, ms: number): Promise<number | null> {
  const timer = setTimeout(() => child.kill('SIGKILL'), ms);
  const [code] = (await once(child, 'exit')) as [number | null];
  clearTimeout(timer);
  return code;
}

async function waitFor(check: () => boolean, ms: number): Promise<void> {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

test('starts, serves, and stops on Ctrl+C', async () => {
  const port = await freePort();
  const { child, stdout, stderr } = startServer(port);
  try {
    await waitFor(() => stdout().includes('Kettlebird runs at'), 10_000);
    assert.match(stdout(), new RegExp(`Kettlebird runs at http://localhost:${port}`));
    assert.match(stdout(), /Press Ctrl\+C to stop\./);

    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(res.status, 200);

    child.kill('SIGINT');
    assert.equal(await exitCode(child, 5_000), 0, stderr());
  } finally {
    child.kill('SIGKILL');
  }
});

// A terminal's Ctrl+C sends SIGINT to the whole process group: to npm and to
// the store. npm then forwards a second SIGINT to the store.
test('Ctrl+C on npm start stops cleanly', async () => {
  const port = await freePort();
  const child = spawn('npm', ['start', '--silent'], {
    detached: true,
    env: { ...process.env, PORT: String(port), KETTLEBIRD_DATA_DIR: mkdtempSync(join(tmpdir(), 'kettlebird-')) },
  });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  try {
    await waitFor(() => out.includes('Kettlebird runs at'), 10_000);
    process.kill(-child.pid!, 'SIGINT');
    const code = await exitCode(child, 5_000);
    assert.match(out, /Kettlebird stopped\./);
    assert.equal(code, 0);
  } finally {
    try {
      process.kill(-child.pid!, 'SIGKILL');
    } catch {
      // the group is already gone
    }
  }
});

test('a busy port gives a plain message', async () => {
  const blocker = await listen();
  const { port } = blocker.address() as { port: number };
  const { child, stderr } = startServer(port);
  try {
    assert.equal(await exitCode(child, 10_000), 1);
    assert.match(stderr(), new RegExp(`Port ${port} is busy`));
    assert.doesNotMatch(stderr(), / {4}at /);
  } finally {
    child.kill('SIGKILL');
    blocker.close();
  }
});
