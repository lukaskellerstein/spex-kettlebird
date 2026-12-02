import { Link } from "react-router-dom";
import { QuoteLine } from "../api";
import { MAX_QUANTITY, useBasket } from "../basket";
import { errorText, money, sizeLabel } from "../text";
import { Photo } from "./Catalogue";
import { useQuote } from "./useQuote";

function problemText(line: QuoteLine) {
  if (line.problem === "gone") return "Toto zboží už neprodáváme. Odeberte ho prosím.";
  if (line.problem === "sold_out") return "Vyprodáno. Odeberte ho prosím.";
  if (line.problem === "not_enough") return `Skladem máme už jen ${line.available} ks.`;
  return null;
}

export default function BasketPage() {
  const { lines, set } = useBasket();
  const { quote, error } = useQuote();
  if (!lines.length)
    return (
      <>
        <h1>Košík je prázdný</h1>
        <Link to="/">Zpět na nabídku</Link>
      </>
    );
  if (error) return <p className="error">{errorText(error)}</p>;
  if (!quote) return <p>Načítám…</p>;
  const blocked = quote.lines.some((l) => l.problem);
  return (
    <>
      <h1>Košík</h1>
      <ul className="lines">
        {quote.lines.map((line) => (
          <li key={line.variant_id}>
            <Photo src={line.photo_url} alt="" />
            <div className="grow">
              <strong>{line.name ?? "Zboží"}</strong> <span className="muted">{sizeLabel(line.size_g)}</span>
              {line.problem && <p className="error">{problemText(line)}</p>}
            </div>
            {line.problem !== "gone" && line.problem !== "sold_out" && (
              <input
                type="number"
                aria-label={`Počet: ${line.name}`}
                min={1}
                max={MAX_QUANTITY}
                value={lines.find((l) => l.variant_id === line.variant_id)?.quantity ?? line.quantity}
                onChange={(e) => e.target.valueAsNumber >= 1 && set(line.variant_id, e.target.valueAsNumber)}
              />
            )}
            <span className="amount">{line.line_total !== undefined && money(line.line_total)}</span>
            <button onClick={() => set(line.variant_id, 0)}>Odebrat</button>
          </li>
        ))}
      </ul>
      <Totals subtotal={quote.subtotal} shipping={quote.shipping} total={quote.total} />
      {blocked ? (
        <p>Před objednáním upravte košík.</p>
      ) : (
        <Link className="button primary" to="/pokladna">Pokračovat k objednávce</Link>
      )}
    </>
  );
}

export function Totals(p: { subtotal?: number; shipping: number; total: number }) {
  return (
    <dl className="totals">
      {p.subtotal !== undefined && (
        <>
          <dt>Zboží</dt>
          <dd>{money(p.subtotal)}</dd>
        </>
      )}
      <dt>Doprava</dt>
      <dd>{money(p.shipping)}</dd>
      <dt>Celkem</dt>
      <dd>
        <strong>{money(p.total)}</strong>
      </dd>
    </dl>
  );
}
