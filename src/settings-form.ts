import type { StoreSettings } from './settings.ts';
import { t } from './texts.ts';

/** The longest text of the terms or the privacy page, in characters (spec 004, D6). */
export const MAX_LEGAL = 100_000;
/** The longest sender address, in characters. */
export const MAX_ADDRESS = 200;

/** The shipping charge and the free-shipping limit: whole koruny, 0 or more, with at most 6 digits. */
const WHOLE = /^\d{1,6}$/;
/**
 * A plain address such as obchod@kettlebird.cz: no name, no spaces, no angle brackets, so
 * it fits in the From header as it is (spec 004, D6).
 */
const ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

export const SETTINGS_INPUTS = ['shipping', 'free_shipping_over', 'terms', 'privacy', 'mail_from'] as const;
export type SettingsInput = Record<(typeof SETTINGS_INPUTS)[number], string>;
export type SettingsErrors = Partial<SettingsInput>;

/** The values of the settings, as the form shows them. */
export function settingsInput(s: StoreSettings): SettingsInput {
  return {
    shipping: String(s.shipping),
    free_shipping_over: s.freeOver === null ? '' : String(s.freeOver),
    terms: s.terms,
    privacy: s.privacy,
    mail_from: s.mailFrom,
  };
}

/**
 * Reads and checks the settings form (spec 004, A4). `settings` is there only when no field
 * has a problem. Each field with a problem gets one message. An empty free-shipping limit
 * turns free shipping off (spec 004, D8).
 */
export function readSettingsForm(form: URLSearchParams): {
  input: SettingsInput;
  settings?: StoreSettings;
  errors: SettingsErrors;
} {
  const input: SettingsInput = {
    shipping: (form.get('shipping') ?? '').trim(),
    free_shipping_over: (form.get('free_shipping_over') ?? '').trim(),
    terms: (form.get('terms') ?? '').replace(/\r\n?/g, '\n').trim(),
    privacy: (form.get('privacy') ?? '').replace(/\r\n?/g, '\n').trim(),
    mail_from: (form.get('mail_from') ?? '').trim(),
  };
  const e = t.admin.errors;
  const errors: SettingsErrors = {};
  if (!WHOLE.test(input.shipping)) errors.shipping = e.shippingWrong;
  if (input.free_shipping_over !== '' && !WHOLE.test(input.free_shipping_over)) errors.free_shipping_over = e.freeOverWrong;
  if ([...input.terms].length > MAX_LEGAL) errors.terms = e.tooLong;
  if ([...input.privacy].length > MAX_LEGAL) errors.privacy = e.tooLong;
  if (input.mail_from.length > MAX_ADDRESS || !ADDRESS.test(input.mail_from)) errors.mail_from = e.mailFromWrong;
  if (Object.keys(errors).length > 0) return { input, errors };
  return {
    input,
    errors,
    settings: {
      shipping: Number(input.shipping),
      freeOver: input.free_shipping_over === '' ? null : Number(input.free_shipping_over),
      terms: input.terms,
      privacy: input.privacy,
      mailFrom: input.mail_from,
    },
  };
}
