import Link from "next/link";
import { getCheckoutState } from "@/modules/checkout/checkout";
import { getDb } from "@/modules/platform/db";

/** Read-only: shows what the confirmed payment produced. It never creates an order. */
export default async function SuccessPage({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
  const { checkout } = await searchParams;
  const s = checkout ? await getCheckoutState(await getDb(), checkout) : null;
  if (!s) return <><h1>Order not found</h1><p><Link href="/">Back to the shop</Link></p></>;
  if (s.orderNumber) {
    return (
      <>
        <h1>Thank you!</h1>
        <p>Your order <strong>#{s.orderNumber}</strong> is paid. A confirmation email is on its way.</p>
        <p><Link href="/">Back to the shop</Link></p>
      </>
    );
  }
  if (s.status === "open") {
    return (
      <>
        <meta httpEquiv="refresh" content="3" />
        <h1>Waiting for your payment to be confirmed…</h1>
        <p className="muted">This page refreshes by itself. If you have paid, your order appears in a moment.</p>
      </>
    );
  }
  return (
    <>
      <h1>No payment received</h1>
      <p>This checkout did not end in a paid order. <Link href="/basket">Back to your basket</Link>.</p>
    </>
  );
}
