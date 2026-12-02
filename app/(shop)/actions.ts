"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BASKET_COOKIE, BasketError, addToBasket, parseBasket, serializeBasket, setQuantity, type BasketItem } from "@/modules/checkout/basket";
import { getDb } from "@/modules/platform/db";

async function readBasket(): Promise<BasketItem[]> {
  return parseBasket((await cookies()).get(BASKET_COOKIE)?.value);
}

async function writeBasket(items: BasketItem[]): Promise<void> {
  (await cookies()).set(BASKET_COOKIE, serializeBasket(items), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

const back = (path: string, e: unknown): never => {
  if (e instanceof BasketError) redirect(`${path}?error=${encodeURIComponent(e.message)}`);
  throw e;
};

export async function addItem(productId: string, form: FormData) {
  try {
    const variantId = String(form.get("variant") ?? "");
    await writeBasket(await addToBasket(await getDb(), await readBasket(), variantId, 1));
  } catch (e) {
    back(`/product/${productId}`, e);
  }
  redirect("/basket");
}

export async function changeQuantity(variantId: string, form: FormData) {
  try {
    await writeBasket(await setQuantity(await getDb(), await readBasket(), variantId, Number(form.get("quantity"))));
  } catch (e) {
    back("/basket", e);
  }
  redirect("/basket");
}

export async function removeItem(variantId: string) {
  await writeBasket((await readBasket()).filter((i) => i.v !== variantId));
  redirect("/basket");
}
