import { notFound, redirect } from "next/navigation";
import { getDb } from "@/modules/platform/db";
import { processProviderEvent } from "@/modules/checkout/checkout";
import { fakePaid, fakeProvider, signFake } from "@/modules/platform/payment";
import { shop } from "@/modules/platform/config";

export const dynamic = "force-dynamic";

/** Stand-in for the provider's hosted page in local development. Not available in production. */
export default async function FakePayPage({ params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV === "production" || process.env.STRIPE_SECRET_KEY) notFound();
  const { id } = await params;
  const db = await getDb();
  const c = (await db.query<{ total_cents: number; provider_session_id: string; status: string }>(
    `SELECT total_cents, provider_session_id, status FROM checkout WHERE id = $1`, [/^[0-9a-f-]{36}$/.test(id) ? id : "00000000-0000-0000-0000-000000000000"],
  )).rows[0];
  if (!c) notFound();

  async function pay() {
    "use server";
    const raw = JSON.stringify({ kind: "paid", sessionId: c.provider_session_id, checkoutId: id, amountCents: c.total_cents });
    const event = fakeProvider.verifyWebhook(raw, signFake(raw));
    fakePaid.push({ sessionId: c.provider_session_id, checkoutId: id, amountCents: c.total_cents, at: new Date() });
    if (event) await processProviderEvent(await getDb(), event);
    redirect(`/checkout/done?checkout=${id}`);
  }
  return (
    <main>
      <h1>Fake payment page (development)</h1>
      <p>Amount: {(c.total_cents / 100).toFixed(2)} {shop.currency}. No card is needed here.</p>
      <form action={pay}><button type="submit">Pay</button></form>
      <p><a href={`/checkout/cancel?checkout=${id}`}>Cancel</a></p>
    </main>
  );
}
