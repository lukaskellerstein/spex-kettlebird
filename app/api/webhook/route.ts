import { processProviderEvent } from "@/modules/checkout/checkout";
import { getDb } from "@/modules/platform/db";
import { getPaymentProvider } from "@/modules/platform/payment";

export const dynamic = "force-dynamic";

/** Provider confirmation endpoint. The signature is always verified before anything is read (AD-3). */
export async function POST(req: Request) {
  const raw = await req.text();
  const provider = getPaymentProvider();
  const sig = req.headers.get("stripe-signature") ?? req.headers.get("x-fake-signature");
  const event = provider.verifyWebhook(raw, sig);
  if (!event) return new Response("invalid signature", { status: 400 });
  const out = await processProviderEvent(await getDb(), event);
  return Response.json({ received: true, result: out.result });
}
