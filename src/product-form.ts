import type { Upload } from './http.ts';
import { hasSizes, KINDS, SIZES, type Kind, type Photo, type SizeValues } from './products.ts';
import { t } from './texts.ts';

/** The longest name and short text a product can have (spec 003, D6). */
export const MAX_NAME = 200;
export const MAX_TEXT = 1000;
/** The biggest photo an owner can upload: 5 MB (spec 003, A6 and D7). */
export const MAX_PHOTO = 5 * 1024 * 1024;
/** The photo types an owner can upload. The type comes from the first bytes of the file. */
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** Price and stock: whole numbers, 0 or more, with at most 7 digits. */
const WHOLE = /^\d{1,7}$/;

/**
 * `price` and `stock`: the one price and stock of a teapot or cup. `price50` to `stock250`:
 * the price and stock of each size of a tea (spec 005, A6).
 */
export const PRODUCT_INPUTS = [
  'name', 'kind', 'description', 'price', 'stock',
  'price50', 'stock50', 'price100', 'stock100', 'price250', 'stock250',
] as const;
export type ProductInput = Record<(typeof PRODUCT_INPUTS)[number], string>;
export type ProductErrors = Partial<Record<keyof ProductInput | 'photo', string>>;
/** `photo` undefined: the photo stays as it is. A tea has `sizes`; a teapot or cup `price` and `stock`. */
export type ProductFields = {
  name: string;
  kind: Kind;
  description: string;
  price?: number;
  stock?: number;
  sizes?: SizeValues;
  photo?: Photo;
};

/** The values of an empty form for a new product. */
export const EMPTY_PRODUCT = Object.fromEntries(PRODUCT_INPUTS.map((name) => [name, ''])) as ProductInput;
EMPTY_PRODUCT.kind = KINDS[0];

function startsWith(bytes: Uint8Array, at: number, sign: number[] | string): boolean {
  const want = typeof sign === 'string' ? [...Buffer.from(sign, 'latin1')] : sign;
  return bytes.length >= at + want.length && want.every((b, i) => bytes[at + i] === b);
}

/** The type of a photo from its first bytes: JPEG, PNG or WebP. Anything else gives undefined. */
export function photoType(bytes: Uint8Array): (typeof UPLOAD_TYPES)[number] | undefined {
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, 0, 'RIFF') && startsWith(bytes, 8, 'WEBP')) return 'image/webp';
  return undefined;
}

/** The uploaded photo. No file picked gives no photo and no error. */
function readPhoto(upload: Upload | undefined): { photo?: Photo; error?: string } {
  if (!upload || (upload.bytes.length === 0 && upload.filename === '')) return {};
  if (upload.bytes.length > MAX_PHOTO) return { error: t.admin.errors.photoTooLarge };
  const type = photoType(upload.bytes);
  if (!type) return { error: t.admin.errors.photoWrongType };
  return { photo: { bytes: upload.bytes, type } };
}

/**
 * Reads and checks the product form (spec 003, A6). `fields` is there only when no field
 * has a problem; each field with a problem gets one message.
 */
export function readProductForm(form: URLSearchParams, upload?: Upload): { input: ProductInput; fields?: ProductFields; errors: ProductErrors } {
  const input = Object.fromEntries(PRODUCT_INPUTS.map((name) => [name, (form.get(name) ?? '').trim()])) as ProductInput;
  const e = t.admin.errors;
  const errors: ProductErrors = {};
  if (input.name === '') errors.name = e.nameMissing;
  else if ([...input.name].length > MAX_NAME) errors.name = e.tooLong;
  if (!(KINDS as readonly string[]).includes(input.kind)) errors.kind = e.kindUnknown;
  if ([...input.description].length > MAX_TEXT) errors.description = e.tooLong;
  // A tea: each size may have no price (it then does not show), and an empty stock is 0.
  // A teapot or cup: one price and one stock, both needed (spec 005, A6).
  const tea = !errors.kind && hasSizes(input.kind as Kind);
  const sizes: SizeValues = {};
  if (tea) {
    for (const grams of SIZES) {
      const price = input[`price${grams}`];
      const stock = input[`stock${grams}`];
      if (price !== '' && !WHOLE.test(price)) errors[`price${grams}`] = e.priceWrong;
      if (stock !== '' && !WHOLE.test(stock)) errors[`stock${grams}`] = e.stockWrong;
      sizes[grams] = { price: price === '' ? null : Number(price), stock: Number(stock) };
    }
  } else {
    if (!WHOLE.test(input.price)) errors.price = e.priceWrong;
    if (!WHOLE.test(input.stock)) errors.stock = e.stockWrong;
  }
  const { photo, error } = readPhoto(upload);
  if (error) errors.photo = error;
  if (Object.keys(errors).length > 0) return { input, errors };
  const common = { name: input.name, kind: input.kind as Kind, description: input.description, photo };
  return {
    input,
    errors,
    fields: tea ? { ...common, sizes } : { ...common, price: Number(input.price), stock: Number(input.stock) },
  };
}
