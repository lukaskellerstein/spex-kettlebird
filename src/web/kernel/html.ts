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

// Where the markup built so far ends:
// text      outside any tag
// lt        just after `<` (a tag may start)
// tag       inside a tag, outside any attribute value (names, spaces)
// afterEq   just after `=` and optional spaces: an attribute value starts here
// unquoted  inside an unquoted attribute value
// dq, sq    inside a double- or single-quoted attribute value
type Context = 'text' | 'lt' | 'tag' | 'afterEq' | 'unquoted' | 'dq' | 'sq';

function advance(context: Context, chunk: string): Context {
  let state = context;
  for (const char of chunk) {
    switch (state) {
      case 'text':
        if (char === '<') state = 'lt';
        break;
      case 'lt':
        if (/[A-Za-z/!?]/.test(char)) state = 'tag';
        else if (char !== '<') state = 'text';
        break;
      case 'tag':
        if (char === '>') state = 'text';
        else if (char === '=') state = 'afterEq';
        break;
      case 'afterEq':
        if (char === '"') state = 'dq';
        else if (char === "'") state = 'sq';
        else if (char === '>') state = 'text';
        else if (!/\s/.test(char)) state = 'unquoted';
        break;
      case 'unquoted':
        if (char === '>') state = 'text';
        else if (/\s/.test(char)) state = 'tag';
        break;
      case 'dq':
        if (char === '"') state = 'tag';
        break;
      case 'sq':
        if (char === "'") state = 'tag';
        break;
    }
  }
  return state;
}

function render(value: HtmlValue): string {
  if (value === null || value === undefined || value === false) return '';
  if (typeof value === 'string') return escapeHtml(value);
  if (typeof value === 'number') return escapeHtml(String(value));
  if (Array.isArray(value)) return value.map((item: HtmlValue) => render(item)).join('');
  if (isSafeHtml(value)) return toHtmlString(value);
  throw new TypeError('html: unsupported interpolated value');
}

// Inside a tag only plain text may go, and only as an attribute value.
function renderAttributeValue(value: HtmlValue): string {
  if (Array.isArray(value) || isSafeHtml(value)) {
    throw new TypeError('html: markup cannot be interpolated inside a tag');
  }
  return render(value);
}

function renderIn(context: Context, value: HtmlValue): string {
  switch (context) {
    case 'text':
      return render(value);
    case 'afterEq':
      return `"${renderAttributeValue(value)}"`;
    case 'dq':
    case 'sq':
      return renderAttributeValue(value);
    default:
      throw new TypeError('html: inside a tag a value may only be a whole or quoted attribute value');
  }
}

// Escapes every interpolated value, by where it lands in the markup built so far:
// - outside a tag: escaped; SafeHtml, and arrays of it, pass through;
// - right after `=`: escaped and wrapped in double quotes;
// - inside a quoted attribute value: escaped;
// - anywhere else inside a tag, or SafeHtml anywhere inside a tag: a TypeError.
export function html(strings: TemplateStringsArray, ...values: readonly HtmlValue[]): SafeHtml {
  let markup = strings[0] ?? '';
  let context = advance('text', markup);
  for (let i = 0; i < values.length; i += 1) {
    const piece = renderIn(context, values[i]);
    const literal = strings[i + 1] ?? '';
    context = advance(advance(context, piece), literal);
    markup += piece + literal;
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
