import { useSyncExternalStore } from "react";
import { api } from "./api";

/** The basket lives in the browser; prices and stock are always asked of the server. */
export interface Item {
  variant_id: number;
  quantity: number;
}

export interface Line extends Item {
  name: string;
  size: number | null;
  unit_price: number;
  line_total: number;
  max_quantity: number;
  problem: string | null;
}

export interface Quote {
  lines: Line[];
  items_total: number;
  shipping: number;
  total: number;
}

const KEY = "kettlebird-basket";
const listeners = new Set<() => void>();

function stored(): string {
  return localStorage.getItem(KEY) ?? "[]";
}

function parse(text: string): Item[] {
  try {
    const items: unknown = JSON.parse(text);
    if (!Array.isArray(items)) return [];
    return items.filter(
      (i) => Number.isInteger(i?.variant_id) && Number.isInteger(i?.quantity) && i.quantity > 0,
    );
  } catch {
    return [];
  }
}

function save(items: Item[]): void {
  localStorage.setItem(KEY, JSON.stringify(items));
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBasket(): Item[] {
  return parse(useSyncExternalStore(subscribe, stored));
}

export function setQuantity(variantId: number, quantity: number): void {
  const items = parse(stored());
  if (quantity <= 0) return save(items.filter((i) => i.variant_id !== variantId));
  const found = items.find((i) => i.variant_id === variantId);
  if (found) found.quantity = quantity;
  else items.push({ variant_id: variantId, quantity });
  save(items);
}

export function clearBasket(): void {
  save([]);
}

export function askQuote(items: Item[]): Promise<Quote> {
  return api<Quote>("/api/basket/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
}

/** Adds one, unless the server says it cannot be ordered. Returns what to tell the customer. */
export async function addOne(variantId: number): Promise<string> {
  const quantity = (parse(stored()).find((i) => i.variant_id === variantId)?.quantity ?? 0) + 1;
  const quote = await askQuote([{ variant_id: variantId, quantity }]);
  const problem = quote.lines[0]?.problem;
  if (problem) return problem;
  setQuantity(variantId, quantity);
  return "Added to the basket";
}
