import { KINDS, type Kind } from './products.ts';
import { t } from './texts.ts';

/** The longest name and short text a product can have (spec 003, D6). */
export const MAX_NAME = 200;
export const MAX_TEXT = 1000;
/** Price and stock: whole numbers, 0 or more, with at most 7 digits. */
const WHOLE = /^\d{1,7}$/;

export const PRODUCT_INPUTS = ['name', 'kind', 'description', 'price', 'stock'] as const;
export type ProductInput = Record<(typeof PRODUCT_INPUTS)[number], string>;
export type ProductErrors = Partial<Record<keyof ProductInput, string>>;
export type ProductFields = { name: string; kind: Kind; description: string; price: number; stock: number };

/** The values of an empty form for a new product. */
export const EMPTY_PRODUCT: ProductInput = { name: '', kind: KINDS[0], description: '', price: '', stock: '' };

/**
 * Reads and checks the product form (spec 003, A6). `fields` is there only when no field
 * has a problem; each field with a problem gets one message.
 */
export function readProductForm(form: URLSearchParams): { input: ProductInput; fields?: ProductFields; errors: ProductErrors } {
  const input = Object.fromEntries(PRODUCT_INPUTS.map((name) => [name, (form.get(name) ?? '').trim()])) as ProductInput;
  const e = t.admin.errors;
  const errors: ProductErrors = {};
  if (input.name === '') errors.name = e.nameMissing;
  else if ([...input.name].length > MAX_NAME) errors.name = e.tooLong;
  if (!(KINDS as readonly string[]).includes(input.kind)) errors.kind = e.kindUnknown;
  if ([...input.description].length > MAX_TEXT) errors.description = e.tooLong;
  if (!WHOLE.test(input.price)) errors.price = e.priceWrong;
  if (!WHOLE.test(input.stock)) errors.stock = e.stockWrong;
  if (Object.keys(errors).length > 0) return { input, errors };
  return {
    input,
    errors,
    fields: {
      name: input.name,
      kind: input.kind as Kind,
      description: input.description,
      price: Number(input.price),
      stock: Number(input.stock),
    },
  };
}
