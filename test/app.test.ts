import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";

async function withServer(fn: (base: string) => Promise<void>) {
  const server = createApp({ db: openDb(":memory:") });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("the app answers on a local port", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "ok");
  });
});

test("an unknown page answers 404", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/nothing-here`);
    assert.equal(res.status, 404);
  });
});
