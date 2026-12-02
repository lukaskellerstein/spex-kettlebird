import { useEffect, useState } from "react";
import { czk } from "./api";
import { askQuote, useBasket, type Item, type Quote } from "./basket";

/** The server's price for the basket as it is now. */
export function useQuote(): { items: Item[]; quote?: Quote; error?: string } {
  const items = useBasket();
  const key = JSON.stringify(items);
  const [state, setState] = useState<{ quote?: Quote; error?: string }>({});
  useEffect(() => {
    let current = true;
    askQuote(JSON.parse(key)).then(
      (quote) => current && setState({ quote }),
      (error: Error) => current && setState({ error: error.message }),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return { items, ...state };
}

export function Totals({ quote }: { quote: Quote }) {
  return (
    <dl>
      <dt>Items</dt>
      <dd>{czk(quote.items_total)}</dd>
      <dt>Shipping</dt>
      <dd>{czk(quote.shipping)}</dd>
      <dt>Total</dt>
      <dd data-testid="total">{czk(quote.total)}</dd>
    </dl>
  );
}
