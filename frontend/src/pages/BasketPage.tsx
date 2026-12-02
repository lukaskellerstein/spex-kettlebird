import { useEffect } from "react";
import { Link } from "react-router-dom";
import { czk } from "../api";
import { setQuantity } from "../basket";
import { Totals, useQuote } from "../quote";

export function BasketPage() {
  const { items, quote, error } = useQuote();

  // A quantity above the stock is brought down to what can be ordered.
  useEffect(() => {
    quote?.lines.forEach((line) => {
      const item = items.find((i) => i.variant_id === line.variant_id);
      if (item && line.max_quantity > 0 && item.quantity > line.max_quantity) {
        setQuantity(line.variant_id, line.max_quantity);
      }
    });
  }, [quote, items]);

  if (items.length === 0) return <p>Your basket is empty.</p>;
  if (error) return <p className="error">{error}</p>;
  if (!quote) return <p>Loading…</p>;
  const blocked = quote.lines.some((line) => line.problem);
  return (
    <>
      <h2>Basket</h2>
      <table>
        <tbody>
          {quote.lines.map((line) => ({
            ...line,
            // Two sizes of one tea are two lines, so the size is part of the name.
            title: line.size ? `${line.name}, ${line.size} g` : line.name,
          })).map((line) => (
            <tr key={line.variant_id}>
              <td>
                {line.title}
                {line.problem && <div className="error">{line.problem}</div>}
              </td>
              <td>
                <input
                  type="number"
                  min={1}
                  max={line.max_quantity}
                  aria-label={`Quantity of ${line.title}`}
                  value={items.find((i) => i.variant_id === line.variant_id)?.quantity ?? 0}
                  onChange={(event) => {
                    const wanted = Math.floor(Number(event.target.value));
                    if (wanted >= 1) {
                      setQuantity(line.variant_id, Math.min(wanted, line.max_quantity || 1));
                    }
                  }}
                />
              </td>
              <td>{czk(line.line_total)}</td>
              <td>
                <button onClick={() => setQuantity(line.variant_id, 0)}>
                  Remove {line.title}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Totals quote={quote} />
      {blocked ? (
        <p className="error">Remove or change the marked items to continue.</p>
      ) : (
        <Link to="/checkout">Go to checkout</Link>
      )}
    </>
  );
}
