import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { App } from "../App";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

type Reply = unknown | ((call: Call) => unknown);

/** A fake API: keys are "METHOD /path". A reply of { __status } is an error answer. */
export function fakeApi(replies: Record<string, Reply>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    const call = { method, path, body };
    calls.push(call);
    const key = `${method} ${path}`;
    const reply = key in replies ? replies[key] : { __status: 404, detail: "Not found" };
    const value = typeof reply === "function" ? reply(call) : reply;
    const status = (value as { __status?: number } | null)?.__status ?? 200;
    return new Response(JSON.stringify(value), { status });
  });
  return calls;
}

export function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}
