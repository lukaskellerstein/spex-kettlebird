import { cancelCheckout } from "@/modules/checkout/checkout";
import { getDb } from "@/modules/platform/db";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("checkout") ?? "";
  if (/^[0-9a-f-]{36}$/.test(id)) await cancelCheckout(await getDb(), id); // releases the hold; no-op once paid
  return new Response(null, { status: 303, headers: { Location: "/checkout?cancelled=1" } });
}
