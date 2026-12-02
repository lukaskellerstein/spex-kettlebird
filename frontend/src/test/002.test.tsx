import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { fakeApi, renderAt, type Call } from "./helpers";

const product = {
  id: 1,
  name: "Sencha",
  kind: "green",
  description: "Grassy.",
  photo_url: "",
  variants: [{ id: 2, size: 100, price: 15900, in_stock: true }],
};

function quote({ body }: Call) {
  const lines = (body as { items: { variant_id: number; quantity: number }[] }).items.map((i) => ({
    ...i,
    name: "Sencha",
    size: 100,
    unit_price: 15900,
    line_total: 15900 * i.quantity,
    max_quantity: 5,
    problem: null,
  }));
  const items_total = lines.reduce((sum, line) => sum + line.line_total, 0);
  return { lines, items_total, shipping: 9900, total: items_total + 9900 };
}

const replies = { "GET /api/products/1": product, "POST /api/basket/quote": quote };

test("A1 add, change and remove basket items, kept over a reload", async () => {
  fakeApi(replies);
  const shop = renderAt("/products/1");
  fireEvent.click(await screen.findByRole("button", { name: "Add to basket" }));
  expect(await screen.findByText("Basket (1)")).toBeTruthy();
  shop.unmount();

  const basket = renderAt("/basket"); // a fresh page reads the stored basket
  const quantity = await screen.findByRole("spinbutton", { name: "Quantity of Sencha, 100 g" });
  fireEvent.change(quantity, { target: { value: "3" } });
  await waitFor(() => expect(screen.getByTestId("total").textContent).toBe("576 CZK"));
  basket.unmount();

  renderAt("/basket");
  fireEvent.click(await screen.findByRole("button", { name: "Remove Sencha, 100 g" }));
  expect(await screen.findByText("Your basket is empty.")).toBeTruthy();
  expect(screen.getByText("Basket (0)")).toBeTruthy();
});

test("A6 draft legal pages are linked and marked unchecked", async () => {
  fakeApi({ "GET /api/products": [] });
  renderAt("/");
  for (const title of ["Privacy", "Terms", "Returns"]) {
    fireEvent.click(screen.getByRole("link", { name: title }));
    expect(screen.getByRole("heading", { name: title })).toBeTruthy();
    expect(screen.getByText(/Unchecked draft/)).toBeTruthy();
  }
});
