// HTML built only through the `html` and `raw` tagged templates (AD-3).

const safeHtmlBrand: unique symbol = Symbol('SafeHtml');

// Markup the kernel may send as is. Only `html` and `raw` build one.
export type SafeHtml = { readonly [safeHtmlBrand]: string };

export type HtmlValue = SafeHtml | string | number | null | undefined | false | readonly HtmlValue[];

function makeSafeHtml(markup: string): SafeHtml {
  return Object.freeze({ [safeHtmlBrand]: markup });
}

export function isSafeHtml(value: unknown): value is SafeHtml {
  return typeof value === 'object' && value !== null && safeHtmlBrand in value;
}

export function toHtmlString(value: SafeHtml): string {
  return value[safeHtmlBrand];
}

const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => escapes[char] ?? char);
}

function render(value: HtmlValue): string {
  if (value === null || value === undefined || value === false) return '';
  if (typeof value === 'string') return escapeHtml(value);
  if (typeof value === 'number') return escapeHtml(String(value));
  if (Array.isArray(value)) return value.map((item: HtmlValue) => render(item)).join('');
  if (isSafeHtml(value)) return toHtmlString(value);
  throw new TypeError('html: unsupported interpolated value');
}

// Escapes every interpolated value. A value right after `=` is an attribute
// value and is wrapped in double quotes. SafeHtml, and arrays of it, pass through.
export function html(strings: TemplateStringsArray, ...values: readonly HtmlValue[]): SafeHtml {
  let markup = strings[0] ?? '';
  for (let i = 0; i < values.length; i += 1) {
    const rendered = render(values[i]);
    const isAttributeValue = /=\s*$/.test(strings[i] ?? '');
    markup += isAttributeValue ? `"${rendered}"` : rendered;
    markup += strings[i + 1] ?? '';
  }
  return makeSafeHtml(markup);
}

// Literal markup written in the source; never a string built at runtime.
export function raw(strings: TemplateStringsArray, ...values: never[]): SafeHtml {
  if (values.length > 0) throw new TypeError('raw accepts literal markup only, without interpolated values');
  if (!Array.isArray(strings) || !Array.isArray((strings as { raw?: unknown }).raw)) {
    throw new TypeError('raw must be used as a tagged template');
  }
  return makeSafeHtml(strings[0] ?? '');
}
