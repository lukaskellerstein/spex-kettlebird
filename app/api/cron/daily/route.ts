import { runDaily } from "@/jobs/daily";
import { getDb } from "@/modules/platform/db";
import { getPaymentProvider } from "@/modules/platform/payment";

export const dynamic = "force-dynamic";

/** Called once a day by the host's scheduler with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("forbidden", { status: 403 });
  return Response.json(await runDaily(await getDb(), getPaymentProvider()));
}
