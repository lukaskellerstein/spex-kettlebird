import { BASKET_COOKIE } from "@/modules/checkout/basket";

/** Landing after the hosted page: only empties the basket cookie. It never creates or changes an order (AD-3). */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("checkout") ?? "";
  const res = new Response(null, { status: 303, headers: { Location: `/checkout/success?checkout=${encodeURIComponent(id)}` } });
  res.headers.append("Set-Cookie", `${BASKET_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  return res;
}
