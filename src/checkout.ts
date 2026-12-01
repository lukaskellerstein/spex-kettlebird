import { t } from './texts.ts';

export type CheckoutValues = {
  name: string;
  street: string;
  city: string;
  /** Always "NNN NN", for example "110 00". */
  postalCode: string;
  email: string;
};
export type CheckoutField = keyof CheckoutValues;
/** A message for each field with a problem. `terms`: the tick that accepts the terms. */
export type CheckoutErrors = Partial<Record<CheckoutField | 'terms', string>>;

/** The fields of the checkout form, in page order, with the name of each input. */
export const CHECKOUT_FIELDS: { field: CheckoutField; input: string; type: string; autocomplete: string }[] = [
  { field: 'name', input: 'name', type: 'text', autocomplete: 'name' },
  { field: 'street', input: 'street', type: 'text', autocomplete: 'street-address' },
  { field: 'city', input: 'city', type: 'text', autocomplete: 'address-level2' },
  { field: 'postalCode', input: 'postal_code', type: 'text', autocomplete: 'postal-code' },
  { field: 'email', input: 'email', type: 'email', autocomplete: 'email' },
];

export const MAX_FIELD_LENGTH = 200;
const POSTAL_CODE = /^(\d{3}) ?(\d{2})$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Reads and checks the checkout form. Each field with a problem gets one message. */
export function readCheckout(form: URLSearchParams): { values: CheckoutValues; errors: CheckoutErrors } {
  const raw = (input: string) => (form.get(input) ?? '').trim();
  const values: CheckoutValues = {
    name: raw('name'),
    street: raw('street'),
    city: raw('city'),
    postalCode: raw('postal_code'),
    email: raw('email'),
  };
  const errors: CheckoutErrors = {};
  const e = t.checkoutErrors;
  const missing: Record<CheckoutField, string> = {
    name: e.nameMissing,
    street: e.streetMissing,
    city: e.cityMissing,
    postalCode: e.postalCodeMissing,
    email: e.emailMissing,
  };
  for (const { field } of CHECKOUT_FIELDS) {
    if (values[field] === '') errors[field] = missing[field];
    else if (values[field].length > MAX_FIELD_LENGTH) errors[field] = e.tooLong;
  }
  if (!errors.street && !/\d/.test(values.street)) errors.street = e.streetNoNumber;
  const postal = values.postalCode.match(POSTAL_CODE);
  if (!errors.postalCode) {
    if (postal) values.postalCode = `${postal[1]} ${postal[2]}`;
    else errors.postalCode = e.postalCodeWrong;
  }
  if (!errors.email && !EMAIL.test(values.email)) errors.email = e.emailWrong;
  // With no tick, the payment does not start (spec 002, A5).
  if (form.get('terms') !== 'yes') errors.terms = e.termsMissing;
  return { values, errors };
}
