import { config } from "./config.ts";
import type { BasketLine } from "./basket.ts";

export type Totals = {
  itemsHellers: number;
  shippingHellers: number;
  totalHellers: number;
};

/** Sum of the lines plus the flat shipping fee. Prices include VAT. */
export function orderTotals(lines: Pick<BasketLine, "priceHellers" | "quantity">[]): Totals {
  const itemsHellers = lines.reduce((s, l) => s + l.priceHellers * l.quantity, 0);
  const shippingHellers = config.shippingFeeHellers;
  return { itemsHellers, shippingHellers, totalHellers: itemsHellers + shippingHellers };
}

export type CheckoutForm = {
  name: string;
  street: string;
  city: string;
  postcode: string;
  country: string;
  email: string;
};

export type FormErrors = Partial<Record<keyof CheckoutForm, string>>;

export const FORM_FIELDS = ["name", "street", "city", "postcode", "country", "email"] as const;

/** Check the checkout form. Returns a message for each field that is wrong; empty when all is fine. */
export function validateCheckout(f: CheckoutForm): FormErrors {
  const errors: FormErrors = {};
  if (!f.name) errors.name = "Please enter your name.";
  if (!f.street) errors.street = "Please enter your street and number.";
  if (!f.city) errors.city = "Please enter your city.";
  if (!f.postcode) errors.postcode = "Please enter your postcode.";
  else if (!/^\d{3} ?\d{2}$/.test(f.postcode)) errors.postcode = "A Czech postcode has five digits, like 110 00.";
  if (!f.country) errors.country = "Please enter your country.";
  else if (!(config.countryAliases as readonly string[]).includes(f.country.toLowerCase())) {
    errors.country = `We ship only inside ${config.country}.`;
  }
  if (!f.email) errors.email = "Please enter your email.";
  else if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(f.email)) errors.email = "Please enter a valid email, like name@example.com.";
  return errors;
}
