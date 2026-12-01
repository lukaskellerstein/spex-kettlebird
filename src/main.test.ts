import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo, Server, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { STORE_DIR } from "./settings.ts";

const MAIN = join(STORE_DIR, "src", "main.ts");
const WITHIN_MS = 5_000;

const folders: string[] = [];
const children: ChildProcess[] = [];

after(() => {
  for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "main-"));
  folders.push(folder);
  return folder;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

interface Run {
  child: ChildProcess;
  stdout(): string;
  stderr(): string;
  // The exit code, or undefined when the child did not exit within ms.
  exited(ms: number): Promise<number | null | undefined>;
}

function startMain(port: number, dataFile: string): Run {
  const child = spawn(process.execPath, [MAIN], {
    cwd: tmpdir(),
    env: { ...process.env, PORT: String(port), DATA_FILE: dataFile },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let stdout = "";
  let stderr = "";
  child.stdout!.on("data", (chunk) => (stdout += chunk));
  child.stderr!.on("data", (chunk) => (stderr += chunk));
  const closed = new Promise<number | null>((resolve) => child.on("close", (code) => resolve(code)));
  return {
    child,
    stdout: () => stdout,
    stderr: () => stderr,
    exited: (ms) => Promise.race([closed, delay(ms, undefined, { ref: false })]),
  };
}

// Polls GET / until it answers 200, at most WITHIN_MS; gives the body.
async function pageOf(port: number, run: Run): Promise<string> {
  const deadline = Date.now() + WITHIN_MS;
  while (Date.now() < deadline && run.child.exitCode === null) {
    try {
      const response = await fetch(`http://localhost:${port}/`);
      const body = await response.text();
      if (response.status === 200) return body;
    } catch {
      // no answer yet
    }
    await delay(50);
  }
  throw new Error(`GET / did not answer 200 within 5 s. stdout: ${run.stdout()} stderr: ${run.stderr()}`);
}

const articlesOf = (page: string): string[] => page.match(/<article data-product="[^"]*">[\s\S]*?<\/article>/g) ?? [];

// A plain TCP server of the test on the port: another program that uses it.
async function listenOn(port: number, host?: string): Promise<{ close(): Promise<void> }> {
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    if (host === undefined) server.listen(port, () => resolve());
    else server.listen(port, host, () => resolve());
  });
  return {
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

test("SIGINT stops the store with code 0, leaves only the data file, and a copy of it shows the same 10 products", async () => {
  const folderA = newFolder();
  const firstPort = await freePort();
  const first = startMain(firstPort, join(folderA, "kettlebird.db"));
  const firstArticles = articlesOf(await pageOf(firstPort, first));
  assert.equal(firstArticles.length, 10);

  first.child.kill("SIGINT");
  assert.equal(await first.exited(WITHIN_MS), 0, `stderr: ${first.stderr()}`);
  assert.match(first.stdout(), /Kettlebird stopped/);
  assert.deepEqual(readdirSync(folderA), ["kettlebird.db"]);

  const folderB = newFolder();
  copyFileSync(join(folderA, "kettlebird.db"), join(folderB, "kettlebird.db"));
  const secondPort = await freePort();
  const second = startMain(secondPort, join(folderB, "kettlebird.db"));
  const secondArticles = articlesOf(await pageOf(secondPort, second));
  assert.deepEqual(secondArticles, firstArticles);

  second.child.kill("SIGTERM");
  assert.equal(await second.exited(WITHIN_MS), 0, `stderr: ${second.stderr()}`);
  assert.deepEqual(readdirSync(folderB), ["kettlebird.db"]);
});

// Polls existsSync on every setImmediate turn, with no sleep; the moment the file exists,
// sends SIGINT to the child. False when the child exited, or WITHIN_MS passed, first.
function sigintWhenFileExists(run: Run, file: string): Promise<boolean> {
  const deadline = Date.now() + WITHIN_MS;
  return new Promise((resolve) => {
    const poll = (): void => {
      if (existsSync(file)) {
        run.child.kill("SIGINT");
        resolve(true);
      } else if (run.child.exitCode !== null || run.child.signalCode !== null || Date.now() > deadline) {
        resolve(false);
      } else setImmediate(poll);
    };
    poll();
  });
}

test("a SIGINT the moment a new data file exists stops the store with code 0, and leaves one seeded data file", async () => {
  const folderA = newFolder();
  const fileA = join(folderA, "kettlebird.db");
  const first = startMain(await freePort(), fileA);
  assert.equal(await sigintWhenFileExists(first, fileA), true, `stdout: ${first.stdout()} stderr: ${first.stderr()}`);

  assert.equal(await first.exited(WITHIN_MS), 0, `stdout: ${first.stdout()} stderr: ${first.stderr()}`);
  assert.equal(first.child.signalCode, null);
  assert.deepEqual(readdirSync(folderA), ["kettlebird.db"]);

  const fileB = join(newFolder(), "kettlebird.db");
  copyFileSync(fileA, fileB);
  const port = await freePort();
  const second = startMain(port, fileB);
  assert.equal(articlesOf(await pageOf(port, second)).length, 10);

  second.child.kill("SIGINT");
  assert.equal(await second.exited(WITHIN_MS), 0, `stderr: ${second.stderr()}`);
});

for (const host of ["127.0.0.1", undefined]) {
  const where = host === undefined ? "with no host" : `on ${host}`;
  test(`a server of the test listening ${where} at the port ends the start with code 1, naming the port, and no data file`, async () => {
    const port = await freePort();
    const server = await listenOn(port, host);
    try {
      const dataFile = join(newFolder(), "kettlebird.db");
      const startedAt = Date.now();
      const run = startMain(port, dataFile);
      const code = await run.exited(WITHIN_MS);

      assert.equal(code, 1, `stdout: ${run.stdout()} stderr: ${run.stderr()}`);
      assert.ok(Date.now() - startedAt <= WITHIN_MS);
      assert.ok(run.stderr().includes(String(port)), `stderr: ${run.stderr()}`);
      assert.ok(run.stderr().includes(`PORT=${port + 1} npm start`), `stderr: ${run.stderr()}`);
      assert.equal(existsSync(dataFile), false);
    } finally {
      await server.close();
    }
  });
}
