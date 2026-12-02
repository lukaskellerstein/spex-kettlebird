import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { fakeApi, renderAt } from "./helpers";

const sencha = {
  id: 1,
  name: "Sencha",
  kind: "green",
  description: "Grassy.",
  photo_url: "/photos/a.svg",
  variants: [{ id: 2, size: 100, price: 15900, in_stock: true }],
};
const pot = {
  ...sencha,
  id: 8,
  name: "Pot",
  kind: "teaware",
  variants: [{ id: 22, size: null, price: 69000, in_stock: false }],
};

test("A5 the front page groups products by kind", async () => {
  fakeApi({
    "GET /api/products": [
      { kind: "green", products: [sencha] },
      { kind: "teaware", products: [pot] },
    ],
  });
  renderAt("/");
  const green = await screen.findByRole("region", { name: "Green tea" });
  expect(within(green).getByText("Sencha")).toBeTruthy();
  expect(within(green).queryByText("Pot")).toBeNull();
  expect(within(screen.getByRole("region", { name: "Teaware" })).getByText("Pot")).toBeTruthy();
});

test("A6 a product page shows photo, text, price and stock", async () => {
  fakeApi({ "GET /api/products/1": sencha, "GET /api/products/8": pot });
  const first = renderAt("/products/1");
  expect(await screen.findByText("Grassy.")).toBeTruthy();
  expect(screen.getByRole("img", { name: "Sencha" }).getAttribute("src")).toBe("/photos/a.svg");
  expect(screen.getByText(/159 CZK/)).toBeTruthy();
  expect(screen.getByText("In stock")).toBeTruthy();
  first.unmount();
  renderAt("/products/8");
  expect(await screen.findByText("Out of stock")).toBeTruthy();
});

test("A6 a hidden product is not found", async () => {
  fakeApi({ "GET /api/products/3": { __status: 404, detail: "Product not found" } });
  renderAt("/products/3");
  expect(await screen.findByText("Product not found")).toBeTruthy();
});
