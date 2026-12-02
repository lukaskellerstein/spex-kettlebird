"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BASKET_COOKIE, parseBasket } from "@/modules/checkout/basket";
import { CheckoutError, startCheckout } from "@/modules/checkout/checkout";
import { getDb } from "@/modules/platform/db";
import { shop } from "@/modules/platform/config";
import { getPaymentProvider } from "@/modules/platform/payment";

export async function placeOrder(form: FormData) {
  const f = (k: string) => String(form.get(k) ?? "");
  let url: string;
  try {
    const items = parseBasket((await cookies()).get(BASKET_COOKIE)?.value);
    const r = await startCheckout(
      await getDb(),
      getPaymentProvider(),
      items,
      { name: f("name"), email: f("email"), addressLine: f("address"), postalCode: f("postal"), city: f("city"), country: f("country") },
      {
        success: (id) => `${shop.baseUrl}/checkout/done?checkout=${id}`,
        cancel: (id) => `${shop.baseUrl}/checkout/cancel?checkout=${id}`,
      },
    );
    url = r.url;
  } catch (e) {
    if (e instanceof CheckoutError) redirect(`/checkout?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  redirect(url);
}
