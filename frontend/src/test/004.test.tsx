import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { fakeApi, renderAt } from "./helpers";

test("A2 back office pages ask for sign-in, also after sign-out", async () => {
  let signedIn = false;
  const calls = fakeApi({
    "GET /api/auth/status": () => ({ setup_needed: false, username: signedIn ? "ann" : null }),
    "POST /api/auth/login": () => {
      signedIn = true;
      return {};
    },
    "POST /api/auth/logout": () => {
      signedIn = false;
      return {};
    },
    "GET /api/admin/products": [],
  });
  renderAt("/admin");
  const button = await screen.findByRole("button", { name: "Sign in" });
  expect(calls.some((c) => c.path.startsWith("/api/admin"))).toBe(false);
  fireEvent.submit(button.closest("form")!);
  fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
  expect(screen.queryByText("Add a product")).toBeNull();
});
