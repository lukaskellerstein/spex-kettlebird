import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { BASKET_COOKIE, parseBasket } from "@/modules/checkout/basket";
import { quote } from "@/modules/checkout/checkout";
import { getDb } from "@/modules/platform/db";
import { formatMoney } from "@/modules/platform/money";
import { shop } from "@/modules/platform/config";
import { placeOrder } from "./actions";

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ error?: string; cancelled?: string }> }) {
  const { error, cancelled } = await searchParams;
  const q = await quote(await getDb(), parseBasket((await cookies()).get(BASKET_COOKIE)?.value));
  if (!q.lines.length) redirect("/basket");
  const money = (c: number) => formatMoney(c, shop.currency, shop.locale);
  return (
    <>
      <h1>Checkout</h1>
      {cancelled && <p className="ok">Payment cancelled. Your basket is still here.</p>}
      {error && <p className="error">{error}</p>}
      <table>
        <tbody>
          {q.lines.map((l) => (
            <tr key={l.variant_id}><td>{l.quantity} × {l.name}{l.label && ` (${l.label})`}</td><td>{money(l.line_cents)}</td></tr>
          ))}
          <tr><td>Shipping within {shop.country}</td><td>{q.shipping_cents === 0 ? "Free" : money(q.shipping_cents)}</td></tr>
          <tr><th>Total (incl. VAT)</th><th>{money(q.total_cents)}</th></tr>
        </tbody>
      </table>
      <h2>Where should we send it?</h2>
      <form action={placeOrder}>
        <label htmlFor="name">Full name</label>
        <input id="name" name="name" required autoComplete="name" />
        <label htmlFor="email">Email (for your confirmation)</label>
        <input id="email" name="email" type="email" required autoComplete="email" />
        <label htmlFor="address">Street and number</label>
        <input id="address" name="address" required autoComplete="street-address" />
        <label htmlFor="postal">Postal code</label>
        <input id="postal" name="postal" required autoComplete="postal-code" />
        <label htmlFor="city">City</label>
        <input id="city" name="city" required autoComplete="address-level2" />
        <label htmlFor="country">Country (2-letter code)</label>
        <input id="country" name="country" required defaultValue={shop.country} maxLength={2} autoComplete="country" />
        <p className="muted">
          By paying you accept our <Link href="/legal/terms">terms</Link> and <Link href="/legal/privacy">privacy notice</Link>{" "}
          (<Link href="/legal/withdrawal">withdrawal</Link>). You pay by card on our payment provider&apos;s secure page; we never see your card details.
        </p>
        <p><button type="submit">Continue to payment</button></p>
      </form>
    </>
  );
}
