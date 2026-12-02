import { useCallback, useEffect, useState } from "react";
import { api, Quote } from "../api";
import { useBasket } from "../basket";

/** The server prices the basket; the browser never decides what something costs. */
export function useQuote() {
  const { lines } = useBasket();
  const [state, setState] = useState<{ key?: string; quote?: Quote; error?: unknown }>({});
  const [turn, setTurn] = useState(0);
  const key = JSON.stringify(lines);
  useEffect(() => {
    let current = true;
    api<Quote>("/basket/quote", "POST", { lines: JSON.parse(key) }).then(
      (quote) => current && setState({ key, quote }),
      (error) => current && setState({ key, error }),
    );
    return () => {
      current = false;
    };
  }, [key, turn]);
  const reload = useCallback(() => setTurn((n) => n + 1), []);
  return { ...state, upToDate: state.key === key, reload };
}
