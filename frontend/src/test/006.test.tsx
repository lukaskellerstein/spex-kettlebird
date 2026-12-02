import { fireEvent, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { fakeApi, renderAt } from "./helpers";

const tea = {
  id: 1,
  name: "Sencha",
  kind: "green",
  description: "Grassy.",
  photo_url: "",
  variants: [
    { id: 1, size: 50, price: 8900, in_stock: false },
    { id: 2, size: 100, price: 15900, in_stock: true },
  ],
};

test("A1 a tea page offers each priced size with its price and stock", async () => {
  fakeApi({ "GET /api/products/1": tea });
  renderAt("/products/1");
  const small = await screen.findByRole("radio", { name: "50 g: 89 CZK, Out of stock" });
  const middle = screen.getByRole("radio", { name: "100 g: 159 CZK, In stock" });
  expect(screen.getAllByRole("radio")).toHaveLength(2);
  const add = screen.getByRole<HTMLButtonElement>("button", { name: "Add to basket" });
  expect((middle as HTMLInputElement).checked).toBe(true);
  expect(add.disabled).toBe(false);
  fireEvent.click(small);
  expect(add.disabled).toBe(true);
});

test("A2 teaware shows no size choice", async () => {
  fakeApi({
    "GET /api/products/8": {
      ...tea,
      id: 8,
      kind: "teaware",
      variants: [{ id: 22, size: null, price: 69000, in_stock: true }],
    },
  });
  renderAt("/products/8");
  expect(await screen.findByText("690 CZK")).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
});
