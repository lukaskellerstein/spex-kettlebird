// The basket lives in the browser: customers have no account.
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type BasketLine = { variant_id: number; quantity: number };
const KEY = "kettlebird.basket";
export const MAX_QUANTITY = 50;

function load(): BasketLine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return raw.filter(
      (l: BasketLine) => Number.isInteger(l.variant_id) && l.quantity >= 1 && l.quantity <= MAX_QUANTITY,
    );
  } catch {
    return [];
  }
}

type Basket = {
  lines: BasketLine[];
  count: number;
  add: (variantId: number) => void;
  set: (variantId: number, quantity: number) => void;
  clear: () => void;
};

const Context = createContext<Basket>(null!);
export const useBasket = () => useContext(Context);

export function BasketProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState(load);
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(lines)), [lines]);
  useEffect(() => {
    // Keep two open tabs in step.
    const sync = (e: StorageEvent) => e.key === KEY && e.newValue !== JSON.stringify(lines) && setLines(load());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [lines]);

  const set = useCallback((variantId: number, quantity: number) => {
    setLines((old) => {
      const q = Math.min(MAX_QUANTITY, Math.max(0, Math.floor(quantity)));
      if (q === 0) return old.filter((l) => l.variant_id !== variantId);
      const line = { variant_id: variantId, quantity: q };
      return old.some((l) => l.variant_id === variantId)
        ? old.map((l) => (l.variant_id === variantId ? line : l))
        : [...old, line];
    });
  }, []);
  const add = useCallback((variantId: number) => {
    setLines((old) =>
      old.some((l) => l.variant_id === variantId)
        ? old.map((l) =>
            l.variant_id === variantId ? { ...l, quantity: Math.min(MAX_QUANTITY, l.quantity + 1) } : l,
          )
        : [...old, { variant_id: variantId, quantity: 1 }],
    );
  }, []);
  const clear = useCallback(() => setLines([]), []);

  const value = useMemo(
    () => ({ lines, count: lines.reduce((n, l) => n + l.quantity, 0), add, set, clear }),
    [lines, add, set, clear],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
