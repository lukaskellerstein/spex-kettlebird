import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, czk } from "../api";
import { clearBasket } from "../basket";
import { Totals, useQuote } from "../quote";

const FIELDS = [
  { name: "name", label: "Name", autoComplete: "name" },
  { name: "email", label: "Email", autoComplete: "email", type: "email" },
  { name: "street", label: "Street and number", autoComplete: "street-address" },
  { name: "city", label: "City", autoComplete: "address-level2" },
  {
    name: "postcode",
    label: "Postcode (5 digits)",
    autoComplete: "postal-code",
    pattern: "\\d{3} ?\\d{2}",
  },
];

interface Placed {
  payment_url: string;
}

export function CheckoutPage() {
  const { items, quote } = useQuote();
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const order = await api<Placed>("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, items }),
      });
      setLeaving(true);
      clearBasket();
      window.location.assign(order.payment_url);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(false);
    }
  }

  if (leaving) return <p>Taking you to the payment page…</p>;
  if (items.length === 0) return <p>Your basket is empty.</p>;
  if (!quote) return <p>Loading…</p>;
  return (
    <>
      <h2>Checkout</h2>
      <ul>
        {quote.lines.map((line) => (
          <li key={line.variant_id}>
            {line.quantity} × {line.name}
            {line.size && `, ${line.size} g`}: {czk(line.line_total)}
          </li>
        ))}
      </ul>
      <Totals quote={quote} />
      <form onSubmit={submit}>
        {FIELDS.map(({ label, ...field }) => (
          <label key={field.name}>
            {label} <input required maxLength={200} {...field} />
          </label>
        ))}
        <p>We ship only within Czechia.</p>
        <p>
          See our <Link to="/terms">terms</Link> and <Link to="/privacy">privacy</Link> pages.
        </p>
        {error && <p className="error">{error}</p>}
        <button disabled={sending}>Place order and pay</button>
      </form>
    </>
  );
}
