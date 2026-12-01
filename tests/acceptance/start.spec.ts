// The start command of 001-store-catalog (contract start.md): `npm start` with its
// PORT and DATA_FILE settings, the seed of a new data file, the data file of an earlier
// start, a port in use, and the one data file that a stop leaves. HTTP only, no browser.

import { test as base, expect } from "@playwright/test";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmdirSync, rmSync, statSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { closest, findAll, parseHtml, textOf, type HtmlElement } from "./support/html";
import { npmStart, type NpmStart } from "./support/npm-start";
import { freePort, STORE_FOLDER } from "./support/store";

const SEED_NAMES = [
  "Gunpowder", "Sencha", "Assam", "Darjeeling", "Da Hong Pao",
  "Tieguanyin", "Chamomile", "Peppermint", "Cast-iron teapot", "Porcelain cup",
];

const GROUPS = ["Green", "Black", "Oolong", "Herbal", "Teapots and cups"];

interface Row {
  group: string | undefined;
  name: string;
  price: string | undefined;
  stock: string | undefined;
}

const SEED_ROWS: Row[] = [
  { group: "Green", name: "Gunpowder", price: "149 CZK", stock: "In stock" },
  { group: "Green", name: "Sencha", price: "189 CZK", stock: "In stock" },
  { group: "Black", name: "Assam", price: "159 CZK", stock: "In stock" },
  { group: "Black", name: "Darjeeling", price: "249 CZK", stock: "In stock" },
  { group: "Oolong", name: "Da Hong Pao", price: "349 CZK", stock: "Out of stock" },
  { group: "Oolong", name: "Tieguanyin", price: "229 CZK", stock: "In stock" },
  { group: "Herbal", name: "Chamomile", price: "119 CZK", stock: "In stock" },
  { group: "Herbal", name: "Peppermint", price: "109 CZK", stock: "In stock" },
  { group: "Teapots and cups", name: "Cast-iron teapot", price: "1290 CZK", stock: "In stock" },
  { group: "Teapots and cups", name: "Porcelain cup", price: "199 CZK", stock: "In stock" },
];

const READY_WITHIN_MS = 5_000;
const STOP_WITHIN_MS = 5_000;
const EXIT_WITHIN_MS = 5_000;
/** How long the timed tests poll, so that a late first 200 shows its time. */
const POLL_TIMED_MS = 10_000;

const sectionsOf = (root: HtmlElement) => findAll(root, "section", "data-group");
const articlesOf = (root: HtmlElement) => findAll(root, "article", "data-product");
const productOf = (article: HtmlElement) => article.attrs["data-product"];
const byName = (a: Row, b: Row) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const sorted = (names: string[]) => [...names].sort();

/** The trimmed text of the first <p> with this attribute in the article. */
function partText(article: HtmlElement, attr: string): string | undefined {
  const part = findAll(article, "p", attr)[0];
  return part ? textOf(part).trim() : undefined;
}

/** (group, name, price, stock) of every article data-product, in the order of the page. */
function rowsOf(page: HtmlElement): Row[] {
  return articlesOf(page).map((article) => ({
    group: closest(article, "section", "data-group")?.attrs["data-group"],
    name: productOf(article),
    price: partText(article, "data-price"),
    stock: partText(article, "data-stock"),
  }));
}

async function readPage(url: string): Promise<HtmlElement> {
  const response = await fetch(`${url}/`);
  return parseHtml(await response.text());
}

/** A plain TCP server of the test: another program that listens on the port. */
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
  let closing: Promise<void> | undefined;
  return {
    close() {
      closing ??= new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      });
      return closing;
    },
  };
}

interface Starts {
  /** a new empty temp folder, removed after the test */
  folder(): string;
  /** `npm start` with these settings; ended after the test */
  start(settings: Record<string, string | undefined>): NpmStart;
  /** `npm start` that must answer GET / with 200 within 5 s */
  startReady(settings: Record<string, string | undefined>, url: string): Promise<NpmStart>;
  /** a TCP server of the test on this port, closed after the test */
  listen(port: number, host?: string): Promise<{ close(): Promise<void> }>;
}

const test = base.extend<{ starts: Starts }>({
  starts: async ({}, use, testInfo) => {
    const folders: string[] = [];
    const runs: NpmStart[] = [];
    const servers: { close(): Promise<void> }[] = [];
    const starts: Starts = {
      folder() {
        const folder = mkdtempSync(path.join(tmpdir(), "kettlebird-"));
        folders.push(folder);
        return folder;
      },
      start(settings) {
        const run = npmStart(settings);
        runs.push(run);
        return run;
      },
      async startReady(settings, url) {
        const run = starts.start(settings);
        const ok = await run.firstOk(`${url}/`, READY_WITHIN_MS);
        if (ok === undefined) {
          throw new Error(`${url}/ did not answer 200 within 5 s. ${run.describe()}`);
        }
        return run;
      },
      async listen(port, host) {
        const server = await listenOn(port, host);
        servers.push(server);
        return server;
      },
    };
    try {
      await use(starts);
    } finally {
      for (const run of runs) await run.kill();
      for (const server of servers) await server.close();
      for (const folder of folders) rmSync(folder, { recursive: true, force: true });
      if (testInfo.status !== testInfo.expectedStatus) {
        for (const [index, run] of runs.entries()) {
          await testInfo.attach(`npm start ${index + 1}`, { body: run.describe(), contentType: "text/plain" });
        }
      }
    }
  },
});

// Two starts and two stops in one test take longer than the 30 s default.
test.describe.configure({ timeout: 60_000 });

/** Step: SIGINT to the process group of the store, and wait until it exits, at most 5 s. */
async function stopStep(run: NpmStart): Promise<void> {
  const tookMs = await run.stopWithSigint(STOP_WITHIN_MS);
  if (tookMs === undefined) {
    throw new Error(`the store did not exit within 5 s of SIGINT. ${run.describe()}`);
  }
}

test("REQ_001_012_AC_1_default_port_3000_within_5_s", async ({ starts }) => {
  const dataFile = path.join(starts.folder(), "kettlebird.db");
  const run = starts.start({ PORT: undefined, DATA_FILE: dataFile });
  const first = await run.firstOk("http://localhost:3000/", POLL_TIMED_MS);

  expect(first, `a first 200 at http://localhost:3000/. ${run.describe()}`).toBeDefined();
  expect(first!.afterMs, "ms from the start to the first 200 at /").toBeLessThanOrEqual(5_000);
  expect(first!.contentType, "Content-Type of /").toMatch(/^text\/html/);
  const page = parseHtml(first!.body);
  const headings = findAll(page, "h1");
  expect(headings.length, "h1 elements").toBe(1);
  expect(textOf(headings[0]).trim(), "the h1").toBe("Kettlebird");
  expect(sorted(articlesOf(page).map(productOf)), "article data-product values").toEqual(sorted(SEED_NAMES));
});

test("REQ_001_013_AC_1_port_setting_3107", async ({ starts }) => {
  const dataFile = path.join(starts.folder(), "kettlebird.db");
  const run = starts.start({ PORT: "3107", DATA_FILE: dataFile });
  const first = await run.firstOk("http://localhost:3107/", READY_WITHIN_MS);

  expect(first, `http://localhost:3107/ answers 200 within 5 s. ${run.describe()}`).toBeDefined();
  expect(first!.contentType, "Content-Type of /").toMatch(/^text\/html/);
  const page = parseHtml(first!.body);
  const headings = findAll(page, "h1");
  expect(headings.length, "h1 elements").toBe(1);
  expect(textOf(headings[0]).trim(), "the h1").toBe("Kettlebird");
  expect(sorted(articlesOf(page).map(productOf)), "article data-product values").toEqual(sorted(SEED_NAMES));
});

test("REQ_001_014_AC_1_first_start_creates_seeded_data_file", async ({ starts }) => {
  const folder = starts.folder();
  const dataFile = path.join(folder, "kettlebird.db");
  expect(existsSync(dataFile), "a file at <folder>/kettlebird.db before the start").toBe(false);

  const port = await freePort();
  const url = `http://localhost:${port}`;
  await starts.startReady({ PORT: String(port), DATA_FILE: dataFile }, url);
  const rows = rowsOf(await readPage(url));

  expect(existsSync(dataFile), "a file at <folder>/kettlebird.db").toBe(true);
  expect(statSync(dataFile).size, "bytes in the data file").toBeGreaterThanOrEqual(1);
  expect([...rows].sort(byName), "rows (group, name, price, stock) of the page").toEqual(
    [...SEED_ROWS].sort(byName),
  );
});

test("REQ_001_015_AC_1_second_start_shows_same_products", async ({ starts }) => {
  const dataFile = path.join(starts.folder(), "kettlebird.db");

  const firstPort = await freePort();
  const firstUrl = `http://localhost:${firstPort}`;
  const first = await starts.startReady({ PORT: String(firstPort), DATA_FILE: dataFile }, firstUrl);
  const firstRows = rowsOf(await readPage(firstUrl));
  await stopStep(first);

  const secondPort = await freePort();
  const secondUrl = `http://localhost:${secondPort}`;
  await starts.startReady({ PORT: String(secondPort), DATA_FILE: dataFile }, secondUrl);
  const secondRows = rowsOf(await readPage(secondUrl));

  expect(secondRows.length, "article data-product elements on the second page").toBe(10);
  expect(sorted(secondRows.map((row) => row.name)), "names on the second page").toEqual(sorted(SEED_NAMES));
  expect(
    Object.fromEntries(secondRows.map((row) => [row.name, row])),
    "rows of the second page, name for name",
  ).toEqual(Object.fromEntries(firstRows.map((row) => [row.name, row])));
  expect([...secondRows].sort(byName), "rows of the second page").toEqual([...SEED_ROWS].sort(byName));
});

test("REQ_001_015_AC_2_existing_file_stock_used_not_seed", async ({ starts }) => {
  const dataFile = path.join(starts.folder(), "kettlebird.db");
  const stockOf = (page: HtmlElement, name: string) => {
    const article = articlesOf(page).find((a) => productOf(a) === name);
    return article ? partText(article, "data-stock") : `(no article data-product="${name}")`;
  };

  const firstPort = await freePort();
  const firstUrl = `http://localhost:${firstPort}`;
  const first = await starts.startReady({ PORT: String(firstPort), DATA_FILE: dataFile }, firstUrl);
  const before = stockOf(await readPage(firstUrl), "Da Hong Pao");
  await stopStep(first);

  const database = new DatabaseSync(dataFile);
  let changes: number;
  try {
    changes = Number(database.prepare("UPDATE products SET stock = 5 WHERE name = 'Da Hong Pao'").run().changes);
  } finally {
    database.close();
  }

  const secondPort = await freePort();
  const secondUrl = `http://localhost:${secondPort}`;
  await starts.startReady({ PORT: String(secondPort), DATA_FILE: dataFile }, secondUrl);
  const after = await readPage(secondUrl);
  const stocks = articlesOf(after).map((article) => ({ name: productOf(article), stock: partText(article, "data-stock") }));

  expect(before, "Da Hong Pao before the change").toBe("Out of stock");
  expect(changes, "rows the UPDATE changed").toBe(1);
  expect(stockOf(after, "Da Hong Pao"), "Da Hong Pao after the second start").toBe("In stock");
  expect(stocks.filter((s) => s.stock === "Out of stock").map((s) => s.name), 'articles that show "Out of stock"').toEqual([]);
  expect(sorted(stocks.map((s) => s.name)), "article data-product values").toEqual(sorted(SEED_NAMES));
});

test("REQ_001_016_AC_1_stopped_store_is_one_file_and_copy_restores", async ({ starts }) => {
  const folderA = starts.folder();
  const firstPort = await freePort();
  const firstUrl = `http://localhost:${firstPort}`;
  const first = await starts.startReady(
    { PORT: String(firstPort), DATA_FILE: path.join(folderA, "kettlebird.db") },
    firstUrl,
  );
  const firstRows = rowsOf(await readPage(firstUrl));

  const stopMs = await first.stopWithSigint(STOP_WITHIN_MS);
  expect(stopMs, `the store exits within 5 s of the SIGINT. ${first.describe()}`).toBeDefined();
  expect(readdirSync(folderA), "entries of folder A").toEqual(["kettlebird.db"]);

  const folderB = starts.folder();
  copyFileSync(path.join(folderA, "kettlebird.db"), path.join(folderB, "kettlebird.db"));
  const secondPort = await freePort();
  const secondUrl = `http://localhost:${secondPort}`;
  await starts.startReady({ PORT: String(secondPort), DATA_FILE: path.join(folderB, "kettlebird.db") }, secondUrl);
  const copyRows = rowsOf(await readPage(secondUrl));

  expect(copyRows.length, "article data-product elements of the start on the copy").toBe(10);
  expect(
    Object.fromEntries(copyRows.map((row) => [row.name, row])),
    "rows of the start on the copy, name for name",
  ).toEqual(Object.fromEntries(firstRows.map((row) => [row.name, row])));
});

test("REQ_001_016_AC_2_data_file_ignored_by_git", async ({ starts }) => {
  const dataFolder = path.join(STORE_FOLDER, "data");
  const defaultFile = path.join(dataFolder, "kettlebird.db");
  const folderBefore = existsSync(dataFolder);
  const fileBefore = existsSync(defaultFile);

  const port = await freePort();
  const run = starts.start({ PORT: String(port), DATA_FILE: undefined });
  try {
    const ok = await run.firstOk(`http://localhost:${port}/`, READY_WITHIN_MS);
    if (ok === undefined) throw new Error(`/ did not answer 200 within 5 s. ${run.describe()}`);
    await stopStep(run);

    const fileAfterStop = existsSync(defaultFile);
    const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], {
      cwd: STORE_FOLDER,
      encoding: "utf8",
    });
    const checkIgnore = spawnSync("git", ["check-ignore", "data/kettlebird.db"], {
      cwd: STORE_FOLDER,
      encoding: "utf8",
    });

    expect(fileAfterStop, "data/kettlebird.db in the store folder after the stop").toBe(true);
    expect(status.status, `git status exit code; stderr: ${status.stderr}`).toBe(0);
    const dataLines = status.stdout
      .split("\n")
      .filter((line) => line !== "")
      .filter((line) =>
        line
          .slice(3)
          .split(" -> ")
          .some((name) => name.replace(/^"/, "").startsWith("data/")),
      );
    expect(dataLines, "git status lines that name a path under data/").toEqual([]);
    expect(checkIgnore.status, `git check-ignore exit code; stderr: ${checkIgnore.stderr}`).toBe(0);
    expect(checkIgnore.stdout.trim(), "what git check-ignore prints").toBe("data/kettlebird.db");
  } finally {
    await run.kill();
    if (!fileBefore) rmSync(defaultFile, { force: true });
    if (!folderBefore && existsSync(dataFolder) && readdirSync(dataFolder).length === 0) rmdirSync(dataFolder);
  }
});

test("REQ_001_018_AC_1_port_in_use_exits_1_naming_port", async ({ starts }) => {
  const runs: { label: string; run: NpmStart; dataFile: string }[] = [];

  const loopback = await starts.listen(3108, "127.0.0.1");
  const firstFile = path.join(starts.folder(), "kettlebird.db");
  const firstRun = starts.start({ PORT: "3108", DATA_FILE: firstFile });
  await firstRun.waitForExit(EXIT_WITHIN_MS);
  await firstRun.kill();
  runs.push({ label: "run 1 (a server on 127.0.0.1:3108)", run: firstRun, dataFile: firstFile });
  await loopback.close();

  await starts.listen(3108);
  const secondFile = path.join(starts.folder(), "kettlebird.db");
  const secondRun = starts.start({ PORT: "3108", DATA_FILE: secondFile });
  await secondRun.waitForExit(EXIT_WITHIN_MS);
  await secondRun.kill();
  runs.push({ label: "run 2 (a server on port 3108, no host)", run: secondRun, dataFile: secondFile });

  for (const { label, run, dataFile } of runs) {
    const exit = run.exit();
    expect(exit, `${label}: npm start exits within 5 s. ${run.describe()}`).toBeDefined();
    expect(exit!.code, `${label}: exit code. ${run.describe()}`).toBe(1);
    expect(exit!.afterMs, `${label}: ms from the start to the exit`).toBeLessThanOrEqual(5_000);
    expect(run.output(), `${label}: stdout and stderr`).toContain("3108");
    expect(existsSync(dataFile), `${label}: a file at its DATA_FILE`).toBe(false);
  }
});

test("REQ_001_019_AC_1_data_file_setting_creates_folder", async ({ starts }) => {
  const folderT = starts.folder();
  expect(existsSync(path.join(folderT, "not-yet")), "T/not-yet before the start").toBe(false);

  const deeper = path.join(folderT, "not-yet", "deeper");
  const dataFile = path.join(deeper, "kettlebird.db");
  const port = await freePort();
  const url = `http://localhost:${port}`;
  await starts.startReady({ PORT: String(port), DATA_FILE: dataFile }, url);
  const names = articlesOf(await readPage(url)).map(productOf);

  expect(existsSync(deeper) && statSync(deeper).isDirectory(), "the folder T/not-yet/deeper").toBe(true);
  expect(existsSync(dataFile), "the file T/not-yet/deeper/kettlebird.db").toBe(true);
  expect(statSync(dataFile).size, "bytes in the data file").toBeGreaterThanOrEqual(1);
  expect(sorted(names), "data-product values on the page").toEqual(sorted(SEED_NAMES));
});

test("TASK_001_04_npm_start_serves_page_photos_and_404", async ({ starts }) => {
  const dataFile = path.join(starts.folder(), "not-yet", "kettlebird.db");
  const url = "http://localhost:3107";
  const run = starts.start({ PORT: "3107", DATA_FILE: dataFile });
  const first = await run.firstOk(`${url}/`, POLL_TIMED_MS);

  expect(first, `a first 200 at ${url}/. ${run.describe()}`).toBeDefined();
  expect(first!.afterMs, "ms from the start to the first 200 at /").toBeLessThanOrEqual(5_000);
  expect(first!.contentType, "Content-Type of /").toMatch(/^text\/html/);

  const page = parseHtml(first!.body);
  const sections = sectionsOf(page);
  expect(sections.map((s) => s.attrs["data-group"]), "section data-group values").toEqual(GROUPS);
  expect(sorted(articlesOf(page).map(productOf)), "article data-product values").toEqual(sorted(SEED_NAMES));
  expect(sections.map((s) => articlesOf(s).length), "articles in each section").toEqual([2, 2, 2, 2, 2]);

  const sources = articlesOf(page).flatMap((a) => findAll(a, "img").map((img) => img.attrs.src ?? "(no src)"));
  expect(sources, "src values of the photos").toHaveLength(10);
  for (const src of sources) {
    const response = await fetch(`${url}${src}`);
    await response.arrayBuffer();
    expect(response.status, `status of GET ${src}`).toBe(200);
    expect(response.headers.get("content-type") ?? "(none)", `Content-Type of ${src}`).toMatch(/^image\//);
  }

  const basket = await fetch(`${url}/basket`);
  await basket.arrayBuffer();
  expect(basket.status, "status of GET /basket").toBe(404);
});

test("TASK_001_05_port_in_use_exits_1_and_sigint_leaves_one_file", async ({ starts }) => {
  const server = await starts.listen(3108);
  const busy = starts.start({ PORT: "3108", DATA_FILE: path.join(starts.folder(), "kettlebird.db") });
  await busy.waitForExit(EXIT_WITHIN_MS);
  await busy.kill();
  await server.close();

  const folderA = starts.folder();
  const port = await freePort();
  const run = await starts.startReady(
    { PORT: String(port), DATA_FILE: path.join(folderA, "kettlebird.db") },
    `http://localhost:${port}`,
  );
  const stopMs = await run.stopWithSigint(STOP_WITHIN_MS);
  const entries = readdirSync(folderA);

  const exit = busy.exit();
  expect(exit, `the run on port 3108 exits within 5 s. ${busy.describe()}`).toBeDefined();
  expect(exit!.code, `exit code of the run on port 3108. ${busy.describe()}`).toBe(1);
  expect(exit!.afterMs, "ms from the start to the exit of the run on port 3108").toBeLessThanOrEqual(5_000);
  expect(busy.output(), "stdout and stderr of the run on port 3108").toContain("3108");
  expect(stopMs, `the store exits within 5 s of the SIGINT. ${run.describe()}`).toBeDefined();
  expect(entries, "entries of folder A").toEqual(["kettlebird.db"]);
});

/** How `node src/main.ts` exited, and when (Date.now()). */
interface NodeExit {
  code: number | null;
  signal: NodeJS.Signals | null;
  at: number;
}

/** `node src/main.ts`, the command of `npm start`, run with no npm around it. */
interface NodeMain {
  startedAt: number;
  output(): string;
  exit(): NodeExit | undefined;
  exited: Promise<void>;
  closed: Promise<void>;
  signalGroup(signal: NodeJS.Signals): void;
  kill(): Promise<void>;
  describe(): string;
}

/** Runs `node src/main.ts` in the store folder, in its own process group, with these settings. */
function nodeMain(settings: Record<string, string>): NodeMain {
  const startedAt = Date.now();
  const child = spawn("node", ["src/main.ts"], {
    cwd: STORE_FOLDER,
    env: { ...process.env, ...settings },
    detached: true, // its own process group, so the SIGINT goes to the group as Ctrl+C does
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  child.on("error", (error) => (output += `\n${error.message}`));
  let exit: NodeExit | undefined;
  const exited = new Promise<void>((resolve) =>
    child.on("exit", (code, signal) => {
      exit = { code, signal, at: Date.now() };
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
  const settingsText = Object.entries(settings).map(([name, value]) => `${name}=${value}`).join(", ");
  return {
    startedAt,
    output: () => output,
    exit: () => exit,
    exited,
    closed,
    signalGroup,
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
          : `exited with ${exit.signal ?? `code ${exit.code}`} after ${exit.at - startedAt} ms`;
      return `node src/main.ts (${settingsText}) ${state}. Its output:\n${output}`;
    },
  };
}

/**
 * Polls existsSync(file) on every setImmediate turn, with no sleep; the moment it is true,
 * sends SIGINT to the process group of the run. Gives the time of the SIGINT, or undefined
 * when the run exited, or `withinMs` passed, before the file was there.
 */
function sigintWhenFileExists(run: NodeMain, file: string, withinMs: number): Promise<number | undefined> {
  const deadline = run.startedAt + withinMs;
  return new Promise((resolve) => {
    const poll = () => {
      if (existsSync(file)) {
        const at = Date.now();
        run.signalGroup("SIGINT");
        resolve(at);
        return;
      }
      if (run.exit() !== undefined || Date.now() > deadline) {
        resolve(undefined);
        return;
      }
      setImmediate(poll);
    };
    poll();
  });
}

/** Polls GET `url` every 100 ms until it answers 200, at most `withinMs` after the start of the run. */
async function firstOkOf(
  run: NodeMain,
  url: string,
  withinMs: number,
): Promise<{ status: number | undefined; body: string | undefined }> {
  const deadline = run.startedAt + withinMs;
  let status: number | undefined;
  while (Date.now() < deadline && run.exit() === undefined) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) });
      const body = await response.text();
      status = response.status;
      if (status === 200) return { status, body };
    } catch {
      // no answer yet
    }
    await delay(100);
  }
  return { status, body: undefined };
}

test("TASK_001_06_sigint_during_first_seed_exits_0_with_one_seeded_file", async ({ starts }) => {
  // 5 runs of two starts each.
  test.setTimeout(150_000);
  const RUNS = 5;
  const mains: NodeMain[] = [];
  const startMain = (settings: Record<string, string>) => {
    const run = nodeMain(settings);
    mains.push(run);
    return run;
  };
  const results: {
    first: NodeMain;
    exit: NodeExit | undefined;
    sigintToExitMs: number | undefined;
    entries: string[];
    second: NodeMain | undefined;
    status: number | undefined;
    rows: Row[];
  }[] = [];

  try {
    for (let index = 1; index <= RUNS; index++) {
      const folderA = starts.folder();
      const fileA = path.join(folderA, "kettlebird.db");
      const first = startMain({ PORT: String(await freePort()), DATA_FILE: fileA });

      const sigintAt = await sigintWhenFileExists(first, fileA, READY_WITHIN_MS);
      if (sigintAt === undefined) {
        throw new Error(`run ${index}: A/kettlebird.db did not appear within 5 s of the start. ${first.describe()}`);
      }

      const left = sigintAt + EXIT_WITHIN_MS - Date.now();
      if (first.exit() === undefined && left > 0) await Promise.race([first.exited, delay(left)]);
      if (first.exit() === undefined) {
        first.signalGroup("SIGKILL");
        await Promise.race([first.exited, delay(1_000)]);
      }
      await Promise.race([first.closed, delay(1_000)]); // the last output
      const exit = first.exit();

      const entries = readdirSync(folderA);

      let second: NodeMain | undefined;
      let status: number | undefined;
      let rows: Row[] = [];
      if (existsSync(fileA)) {
        const fileB = path.join(starts.folder(), "kettlebird.db");
        copyFileSync(fileA, fileB);
        const port = await freePort();
        second = startMain({ PORT: String(port), DATA_FILE: fileB });
        const answer = await firstOkOf(second, `http://localhost:${port}/`, READY_WITHIN_MS);
        status = answer.status;
        if (answer.body !== undefined) rows = rowsOf(parseHtml(answer.body));
        second.signalGroup("SIGINT");
        await Promise.race([second.exited, delay(STOP_WITHIN_MS)]);
      }

      results.push({
        first,
        exit,
        sigintToExitMs: exit === undefined ? undefined : exit.at - sigintAt,
        entries,
        second,
        status,
        rows,
      });
    }
  } finally {
    for (const run of mains) await run.kill();
  }

  const firstStarts = results.map((r, i) => `run ${i + 1}: ${r.first.describe()}`).join("\n");
  const secondStarts = results
    .map((r, i) => `run ${i + 1}: ${r.second?.describe() ?? "(no A/kettlebird.db to copy)"}`)
    .join("\n");

  expect(results.map((r) => r.exit?.code), `exit code of the first start, run by run.\n${firstStarts}`).toEqual([
    0, 0, 0, 0, 0,
  ]);
  expect(results.map((r) => r.exit?.signal), `signal that ended the first start, run by run.\n${firstStarts}`).toEqual([
    null, null, null, null, null,
  ]);
  for (const [i, r] of results.entries()) {
    expect(r.sigintToExitMs ?? Number.POSITIVE_INFINITY, `run ${i + 1}: ms from the SIGINT to the exit`).toBeLessThanOrEqual(
      5_000,
    );
  }
  expect(results.map((r) => r.entries), "entries of folder A, run by run").toEqual([
    ["kettlebird.db"],
    ["kettlebird.db"],
    ["kettlebird.db"],
    ["kettlebird.db"],
    ["kettlebird.db"],
  ]);
  expect(results.map((r) => r.status), `status of GET / of the start on the copy, run by run.\n${secondStarts}`).toEqual([
    200, 200, 200, 200, 200,
  ]);
  expect(results.map((r) => r.rows.length), "article data-product elements on the copy, run by run").toEqual([
    10, 10, 10, 10, 10,
  ]);
  for (const [i, r] of results.entries()) {
    expect(sorted(r.rows.map((row) => row.name)), `run ${i + 1}: names on the copy`).toEqual(sorted(SEED_NAMES));
    expect([...r.rows].sort(byName), `run ${i + 1}: rows (group, name, price, stock) on the copy`).toEqual(
      [...SEED_ROWS].sort(byName),
    );
  }
});
