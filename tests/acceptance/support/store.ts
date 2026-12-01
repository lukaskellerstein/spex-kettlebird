// Starts the store the way the owners do: `npm start` in the folder of package.json,
// with PORT and DATA_FILE set (contract start.md). Each test gets its own store, on a
// free port, with its data file in a new empty temp folder.

import { test as base, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

/** The folder of the store: the folder of package.json. ESM has no __dirname (D1). */
export const STORE_FOLDER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
);

const READY_WITHIN_MS = 5_000;
const POLL_EVERY_MS = 100;

export interface RunningStore {
  /** http://localhost:<port>, with no slash at the end */
  url: string;
  port: number;
  /** the DATA_FILE the store was started with */
  dataFile: string;
  /** what npm start printed so far, stdout and stderr */
  output(): string;
}

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/**
 * Runs `npm start` with PORT set to a free port and DATA_FILE set to kettlebird.db in a
 * new empty temp folder, and polls GET / every 100 ms until it answers 200, at most 5 s.
 */
export async function startStore(): Promise<RunningStore & { stop(): Promise<void> }> {
  const folder = mkdtempSync(path.join(tmpdir(), "kettlebird-"));
  const dataFile = path.join(folder, "kettlebird.db");
  const port = await freePort();
  const url = `http://localhost:${port}`;

  const child = spawn("npm", ["start"], {
    cwd: STORE_FOLDER,
    env: { ...process.env, PORT: String(port), DATA_FILE: dataFile },
    detached: true, // its own process group, so stop() reaches node under npm too
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  child.on("error", (error) => (output += `\n${error.message}`));
  let exitedWith: string | undefined;
  const exited = new Promise<void>((resolve) =>
    child.on("exit", (code, signal) => {
      exitedWith = signal ?? `code ${code}`;
      resolve();
    }),
  );

  const groupAlive = () => {
    try {
      process.kill(-child.pid!, 0);
      return true;
    } catch {
      return false;
    }
  };
  const signalGroup = (signal: NodeJS.Signals) => {
    try {
      process.kill(-child.pid!, signal);
    } catch {
      // the group is gone already
    }
  };

  const stop = async () => {
    if (child.pid !== undefined) {
      signalGroup("SIGTERM");
      const deadline = Date.now() + 3_000;
      while (groupAlive() && Date.now() < deadline) await delay(50);
      if (groupAlive()) signalGroup("SIGKILL");
      if (exitedWith === undefined) await Promise.race([exited, delay(1_000)]);
    }
    rmSync(folder, { recursive: true, force: true });
  };

  const deadline = Date.now() + READY_WITHIN_MS;
  let lastSeen = "no answer";
  while (Date.now() < deadline && exitedWith === undefined) {
    try {
      const response = await fetch(`${url}/`, {
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
      });
      await response.arrayBuffer();
      if (response.status === 200) return { url, port, dataFile, output: () => output, stop };
      lastSeen = `status ${response.status}`;
    } catch (error) {
      lastSeen = (error as Error).message;
    }
    await delay(POLL_EVERY_MS);
  }
  const state = exitedWith === undefined ? "still running" : `exited with ${exitedWith}`;
  await stop();
  throw new Error(
    `npm start (PORT=${port}, DATA_FILE=${dataFile}) did not answer GET / with 200 ` +
      `within 5 s (last: ${lastSeen}; npm start ${state}). Its output:\n${output}`,
  );
}

/** `test` with a `store` fixture: a store of its own, started fresh for each test. */
export const test = base.extend<{ store: RunningStore }>({
  store: async ({}, use, testInfo) => {
    const store = await startStore();
    try {
      await use(store);
    } finally {
      await store.stop();
      if (testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach("npm start output", {
          body: store.output(),
          contentType: "text/plain",
        });
      }
    }
  },
});

export { expect };
