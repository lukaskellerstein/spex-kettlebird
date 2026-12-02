"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/modules/backoffice/guard";
import { CatalogError, addSize, createProduct, setHidden, setStock, setVariantHidden, setVariantPrice, updateProduct } from "@/modules/catalog/catalog";
import { markShipped } from "@/modules/orders/orders";
import { getDb } from "@/modules/platform/db";
import { parseMoney } from "@/modules/platform/money";
import { checkPhoto, savePhoto } from "@/modules/platform/storage";

async function readPhotoField(form: FormData): Promise<string | null> {
  const f = form.get("photo");
  if (!(f instanceof File) || f.size === 0) return null;
  const bytes = new Uint8Array(await f.arrayBuffer());
  const check = checkPhoto(f.type, bytes);
  if (!check.ok) throw new CatalogError(check.message);
  return savePhoto(bytes, check.ext);
}

function fail(path: string, e: unknown): never {
  if (e instanceof CatalogError) redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(e.message)}`);
  throw e;
}

export async function addProduct(form: FormData) {
  await requireOwner();
  let id: string;
  try {
    const price = parseMoney(String(form.get("price") ?? ""));
    if (price === null) throw new CatalogError("Price must be an amount like 12.90.");
    const stock = Number(form.get("stock") ?? 0);
    const photoUrl = await readPhotoField(form);
    id = await createProduct(await getDb(), {
      kindId: String(form.get("kind")),
      name: String(form.get("name") ?? ""),
      description: String(form.get("description") ?? ""),
      priceCents: price,
      stock,
      photoUrl,
    });
  } catch (e) {
    fail("/admin/products/new", e);
  }
  revalidatePath("/admin");
  redirect(`/admin/products/${id}?saved=1`);
}

export async function saveProduct(id: string, form: FormData) {
  await requireOwner();
  const path = `/admin/products/${id}`;
  try {
    const rawPrice = form.get("price");
    const price = rawPrice === null ? undefined : parseMoney(String(rawPrice));
    if (price === null) throw new CatalogError("Price must be an amount like 12.90.");
    const photoUrl = await readPhotoField(form);
    await updateProduct(await getDb(), id, {
      kindId: String(form.get("kind")),
      name: String(form.get("name") ?? ""),
      description: String(form.get("description") ?? ""),
      priceCents: price,
      photoUrl,
    });
  } catch (e) {
    fail(path, e);
  }
  revalidatePath("/admin");
  redirect(`${path}?saved=1`);
}

export async function saveStock(id: string, variantId: string, form: FormData) {
  await requireOwner();
  const path = `/admin/products/${id}`;
  try {
    const raw = String(form.get("stock") ?? "").trim();
    if (!/^-?\d+$/.test(raw)) throw new CatalogError("Stock must be a whole number.");
    await setStock(await getDb(), variantId, Number(raw));
  } catch (e) {
    fail(path, e);
  }
  revalidatePath("/admin");
  redirect(`${path}?saved=1`);
}

export async function saveSize(id: string, variantId: string, form: FormData) {
  await requireOwner();
  const path = `/admin/products/${id}`;
  try {
    const price = parseMoney(String(form.get("price") ?? ""));
    if (price === null) throw new CatalogError("Price must be an amount like 12.90.");
    const raw = String(form.get("stock") ?? "").trim();
    if (!/^-?\d+$/.test(raw)) throw new CatalogError("Stock must be a whole number.");
    const db = await getDb();
    await setVariantPrice(db, variantId, price);
    await setStock(db, variantId, Number(raw));
  } catch (e) {
    fail(path, e);
  }
  revalidatePath("/admin");
  redirect(`${path}?saved=1`);
}

export async function addSizeAction(id: string, form: FormData) {
  await requireOwner();
  const path = `/admin/products/${id}`;
  try {
    const price = parseMoney(String(form.get("price") ?? ""));
    if (price === null) throw new CatalogError("Price must be an amount like 12.90.");
    const raw = String(form.get("stock") ?? "").trim();
    if (!/^\d+$/.test(raw)) throw new CatalogError("Stock must be a whole number.");
    await addSize(await getDb(), id, String(form.get("size") ?? ""), price, Number(raw));
  } catch (e) {
    fail(path, e);
  }
  revalidatePath("/admin");
  redirect(`${path}?saved=1`);
}

export async function toggleSizeHidden(id: string, variantId: string, hidden: boolean) {
  await requireOwner();
  await setVariantHidden(await getDb(), variantId, hidden);
  revalidatePath("/admin");
  redirect(`/admin/products/${id}?saved=1`);
}

export async function shipOrder(id: string) {
  await requireOwner();
  await markShipped(await getDb(), id);
  revalidatePath("/admin/orders");
  redirect("/admin/orders");
}

export async function toggleHidden(id: string, hidden: boolean) {
  await requireOwner();
  await setHidden(await getDb(), id, hidden);
  revalidatePath("/admin");
  redirect(`/admin/products/${id}?saved=1`);
}
