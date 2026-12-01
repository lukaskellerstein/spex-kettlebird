// Runs `npm start` the way the owners do, in the folder of package.json, with the
// settings each start test gives (contract start.md), and watches it: what it prints,
// when it exits and with which code, and when "/" first answers 200. Script tests use
// HTTP only (.claude/rules/browser-tests.md): plain Node fetch, never a browser.

import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { STORE_FOLDER } from "./store";

const POLL_EVERY_MS = 100;

export interface Exit {
  code: number | null;
  signal: NodeJS.Signals | null;
  /** ms from the start to the exit of npm start */
  afterMs: number;
}

export interface FirstOk {
  /** ms from the start to the first answer with status 200 */
  afterMs: number;
  contentType: string;
  body: string;
}

export interface NpmStart {
  /** what npm start printed so far, stdout and stderr together */
  output(): string;
  /** how npm start exited, once it has */
  exit(): Exit | undefined;
  /** Waits until npm start exits, at most until `withinMsOfStart` after its start. */
  waitForExit(withinMsOfStart: number): Promise<Exit | undefined>;
  /**
   * Polls GET `url` every 100 ms until it answers 200, at most until `withinMsOfStart`
   * after the start, and stops early when npm start exits.
   */
  firstOk(url: string, withinMsOfStart: number): Promise<FirstOk | undefined>;
  /**
   * Sends SIGINT to the process group of npm start, as Ctrl+C in a terminal does, and
   * waits until every process of the group has exited, at most `withinMs`. Gives the ms
   * from the SIGINT to that exit, or undefined when it did not exit in time.
   */
  stopWithSigint(withinMs: number): Promise<number | undefined>;
  /** Ends the whole process group, whatever its state: SIGTERM, then SIGKILL. */
  kill(): Promise<void>;
  /** The settings, the state and the output, for a failure message. */
  describe(): string;
}

/** `settings`: a value sets the variable, `undefined` removes it from the environment. */
export function npmStart(
  settings: Record<string, string | undefined>,
  cwd: string = STORE_FOLDER,
): NpmStart {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const [name, value] of Object.entries(settings)) {
    if (value === undefined) delete env[name];
    else env[name] = value;
  }

  const startedAt = Date.now();
  const child = spawn("npm", ["start"], {
    cwd,
    env,
    detached: true, // its own process group, so a signal reaches node under npm too
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  child.on("error", (error) => (output += `\n${error.message}`));

  let exit: Exit | undefined;
  const exited = new Promise<void>((resolve) =>
    child.on("exit", (code, signal) => {
      exit = { code, signal, afterMs: Date.now() - startedAt };
      resolve();
    }),
  );
  const closed = new Promise<void>((resolve) => child.on("close", () => resolve()));

  const groupAlive = () => {
    if (child.pid === undefined) return false;
    try {
      process.kill(-child.pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const signalGroup = (signal: NodeJS.Signals) => {
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, signal);
    } catch {
      // the group is gone already
    }
  };

  const settingsText = Object.entries(settings)
    .map(([name, value]) => (value === undefined ? `${name} removed` : `${name}=${value}`))
    .join(", ");

  return {
    output: () => output,
    exit: () => exit,

    async waitForExit(withinMsOfStart) {
      const left = startedAt + withinMsOfStart - Date.now();
      if (exit === undefined && left > 0) await Promise.race([exited, delay(left)]);
      if (exit !== undefined) await Promise.race([closed, delay(1_000)]); // the last output
      return exit;
    },

    async firstOk(url, withinMsOfStart) {
      const deadline = startedAt + withinMsOfStart;
      while (Date.now() < deadline && exit === undefined) {
        try {
          const response = await fetch(url, {
            signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
          });
          const at = Date.now();
          const body = await response.text();
          if (response.status === 200) {
            return {
              afterMs: at - startedAt,
              contentType: response.headers.get("content-type") ?? "(none)",
              body,
            };
          }
        } catch {
          // no answer yet
        }
        await delay(POLL_EVERY_MS);
      }
      return undefined;
    },

    async stopWithSigint(withinMs) {
      const sentAt = Date.now();
      signalGroup("SIGINT");
      while (Date.now() - sentAt <= withinMs) {
        if (exit !== undefined && !groupAlive()) return Date.now() - sentAt;
        await delay(20);
      }
      return undefined;
    },

    async kill() {
      if (groupAlive()) {
        signalGroup("SIGTERM");
        const deadline = Date.now() + 3_000;
        while (groupAlive() && Date.now() < deadline) await delay(50);
        if (groupAlive()) signalGroup("SIGKILL");
      }
      if (exit === undefined) await Promise.race([exited, delay(1_000)]);
    },

    describe() {
      const state =
        exit === undefined
          ? "still running"
          : `exited with ${exit.signal ?? `code ${exit.code}`} after ${exit.afterMs} ms`;
      return `npm start (${settingsText}) ${state}. Its output:\n${output}`;
    },
  };
}
