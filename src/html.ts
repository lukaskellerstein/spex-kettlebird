// A tagged template for HTML. Every value is escaped, unless it is the result
// of another `html` call. Arrays are joined, each item by the same rule.
// Product names and texts reach the page only through this template.

const SAFE = Symbol('SafeHtml');

export type SafeHtml = { readonly [SAFE]: true; readonly value: string };

export type HtmlValue = SafeHtml | string | number | null | undefined | false | readonly HtmlValue[];

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

function isSafe(value: unknown): value is SafeHtml {
  return typeof value === 'object' && value !== null && SAFE in value;
}

function render(value: HtmlValue): string {
  if (value === null || value === undefined || value === false) return '';
  if (isSafe(value)) return value.value;
  if (Array.isArray(value)) return value.map((item: HtmlValue) => render(item)).join('');
  return escapeHtml(String(value));
}

export function html(strings: TemplateStringsArray, ...values: HtmlValue[]): SafeHtml {
  let out = strings[0] ?? '';
  for (let i = 0; i < values.length; i++) {
    out += render(values[i]) + (strings[i + 1] ?? '');
  }
  return { [SAFE]: true, value: out };
}

/** Marks trusted text, such as a whole page, as HTML that needs no escaping. */
export function toHtmlString(value: SafeHtml): string {
  return value.value;
}
