import { FormEvent, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api } from "../api";
import { useBasket } from "../basket";
import { errorText, money, sizeLabel } from "../text";
import { Totals } from "./BasketPage";
import { useQuote } from "./useQuote";

export const LAST_ORDER = "kettlebird.lastOrder";
const ATTEMPT = "kettlebird.attempt";
const FIELDS = [
  { name: "name", label: "Jméno a příjmení", autoComplete: "name" },
  { name: "email", label: "E-mail", autoComplete: "email", type: "email" },
  { name: "street", label: "Ulice a číslo domu", autoComplete: "street-address" },
  { name: "city", label: "Obec", autoComplete: "address-level2" },
  { name: "postcode", label: "PSČ", autoComplete: "postal-code" },
] as const;

// crypto.randomUUID needs https; getRandomValues works everywhere.
function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * The same order sent again (double click, or Back from the payment page) keeps
 * its key, so the server returns the first order instead of making a second one.
 */
function checkoutKey(content: string) {
  const saved = JSON.parse(sessionStorage.getItem(ATTEMPT) ?? "null");
  if (saved?.content === content) return saved.key as string;
  const key = uuid();
  sessionStorage.setItem(ATTEMPT, JSON.stringify({ content, key }));
  return key;
}

export default function CheckoutPage() {
  const { lines } = useBasket();
  const { quote, upToDate, reload, error: quoteError } = useQuote();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();

  if (!lines.length) return <Navigate to="/kosik" replace />;
  if (quoteError) return <p className="error">{errorText(quoteError)}</p>;
  if (!quote) return <p>Načítám…</p>;
  const blocked = quote.lines.some((l) => l.problem);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const customer = Object.fromEntries(new FormData(event.currentTarget));
    const order = { lines, customer, expected_total: quote!.total };
    setSending(true);
    setError(undefined);
    try {
      let placed;
      for (let attempt = 0; ; attempt++) {
        try {
          placed = await api<{ order_token: string; redirect_url: string }>("/checkout", "POST", {
            ...order,
            checkout_key: checkoutKey(JSON.stringify(order)),
          });
          break;
        } catch (e) {
          // The earlier order with this key is finished; this is a new one.
          if (attempt || (e as { code?: string }).code !== "checkout_already_used") throw e;
          sessionStorage.removeItem(ATTEMPT);
        }
      }
      localStorage.setItem(LAST_ORDER, placed!.order_token);
      window.location.assign(placed!.redirect_url);
    } catch (e) {
      setError(errorText(e));
      setSending(false);
      reload();
    }
  }

  return (
    <>
      <h1>Objednávka</h1>
      <ul className="summary">
        {quote.lines.map((l) => (
          <li key={l.variant_id}>
            {l.quantity}× {l.name} {sizeLabel(l.size_g)}
            <span>{l.line_total !== undefined && money(l.line_total)}</span>
          </li>
        ))}
      </ul>
      <Totals subtotal={quote.subtotal} shipping={quote.shipping} total={quote.total} />
      {error && <p className="error" role="alert">{error}</p>}
      {blocked && (
        <p className="error">
          Některé zboží není k dispozici. <Link to="/kosik">Upravte košík.</Link>
        </p>
      )}
      <form onSubmit={submit} className="form">
        {FIELDS.map(({ label, ...field }) => (
          <label key={field.name}>
            {label}
            <input {...field} required maxLength={field.name === "postcode" ? 10 : 200} />
          </label>
        ))}
        <p className="muted">Doručujeme jen po České republice. Potvrzení pošleme e-mailem.</p>
        <button className="primary" disabled={sending || blocked || !upToDate}>
          {sending ? "Odesílám…" : `Zaplatit ${money(quote.total)}`}
        </button>
      </form>
    </>
  );
}
