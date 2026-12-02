import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { KINDS, SIZES, insertProduct } from "./products.ts";
import type { Kind } from "./products.ts";

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

export type ProductForm = { name: string; kind: string; text: string; price: string; stock: string };
export type ProductErrors = Partial<Record<keyof ProductForm | "photo", string>>;

/** The image type by its first bytes, never by the file name the browser sent. */
export function sniffImage(data: Buffer): { ext: string } | undefined {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: ".png" };
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return { ext: ".jpg" };
  if (data.length >= 12 && data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP") {
    return { ext: ".webp" };
  }
  return undefined;
}

/** A price in CZK ("149", "129,50", "129.5") to hellers. NaN when it is not a price. */
export function parsePriceHellers(text: string): number {
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!m) return NaN;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

export function slugify(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s.slice(0, 60) || "product";
}

function uniqueSlug(db: DatabaseSync, name: string): string {
  const base = slugify(name);
  let slug = base;
  for (let n = 2; db.prepare("SELECT 1 FROM products WHERE slug = ?").get(slug); n++) slug = `${base}-${n}`;
  return slug;
}

export function validateProductForm(f: ProductForm, photo: Buffer | undefined): ProductErrors {
  const e: ProductErrors = {};
  if (!f.name) e.name = "Enter a name.";
  if (!(KINDS as readonly string[]).includes(f.kind)) e.kind = "Choose a kind.";
  if (!f.text) e.text = "Enter a text.";
  const price = parsePriceHellers(f.price);
  if (Number.isNaN(price)) e.price = "Enter a price in CZK, for example 149 or 129,50.";
  if (!/^\d{1,6}$/.test(f.stock)) e.stock = "Enter the stock as a whole number, 0 or more.";
  if (!photo || photo.length === 0) e.photo = "Choose a photo.";
  else if (photo.length > MAX_PHOTO_BYTES) e.photo = "The photo is too big. The limit is 2 MB.";
  else if (!sniffImage(photo)) e.photo = "The photo must be a PNG, JPEG or WebP image.";
  return e;
}

/** Hellers as the text of a price field: "149" or "129,50". */
export function priceFieldText(hellers: number): string {
  const whole = Math.floor(hellers / 100);
  const rest = hellers % 100;
  return rest === 0 ? String(whole) : `${whole},${String(rest).padStart(2, "0")}`;
}

export type EditForm = { text: string; price: string; stock: string };

export function validateEditForm(f: EditForm): Partial<Record<keyof EditForm, string>> {
  const e: Partial<Record<keyof EditForm, string>> = {};
  if (!f.text) e.text = "Enter a text.";
  if (Number.isNaN(parsePriceHellers(f.price))) e.price = "Enter a price in CZK, for example 149 or 129,50.";
  if (!/^\d{1,6}$/.test(f.stock)) e.stock = "Enter the stock as a whole number, 0 or more.";
  return e;
}

/** The form of a tea: the text, and a price and stock for each size. Field names: price_100, stock_100. */
export type TeaEditForm = { text: string } & Record<string, string>;

export function teaFieldNames(grams: number): { price: string; stock: string } {
  return { price: `price_${grams}`, stock: `stock_${grams}` };
}

export function validateTeaEditForm(f: TeaEditForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.text) e.text = "Enter a text.";
  for (const grams of SIZES) {
    const n = teaFieldNames(grams);
    if (Number.isNaN(parsePriceHellers(f[n.price] ?? ""))) e[n.price] = "Enter a price in CZK, for example 149 or 129,50.";
    if (!/^\d{1,6}$/.test(f[n.stock] ?? "")) e[n.stock] = "Enter the stock as a whole number, 0 or more.";
  }
  return e;
}

/** Save the photo and the product. The form must be valid. Returns the new product id. */
export async function addProduct(
  db: DatabaseSync,
  uploadDir: string,
  f: ProductForm,
  photo: Buffer,
): Promise<number> {
  const file = `${randomBytes(8).toString("hex")}${sniffImage(photo)!.ext}`;
  await mkdir(uploadDir, { recursive: true });
  await writeFile(join(uploadDir, file), photo);
  return insertProduct(db, {
    slug: uniqueSlug(db, f.name),
    kind: f.kind as Kind,
    name: f.name,
    photo: file,
    text: f.text,
    priceHellers: parsePriceHellers(f.price),
    stock: Number(f.stock),
  });
}
