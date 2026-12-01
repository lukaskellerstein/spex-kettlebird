// A tiny HTML template helper. Every value put into html`...` is escaped,
// unless it is already SafeHtml (made by html`...` or raw()).

export class SafeHtml {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
  toString(): string {
    return this.value;
  }
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

function renderValue(value: unknown): string {
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(renderValue).join("");
  if (value === null || value === undefined || value === false) return "";
  return escapeHtml(String(value));
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): SafeHtml {
  let out = strings[0] ?? "";
  for (let i = 0; i < values.length; i++) {
    out += renderValue(values[i]) + (strings[i + 1] ?? "");
  }
  return new SafeHtml(out);
}

/** Mark trusted markup as safe. Never pass user input here. */
export function raw(markup: string): SafeHtml {
  return new SafeHtml(markup);
}

/** Turn plain text with blank lines into paragraphs, escaped. */
export function paragraphs(text: string): SafeHtml {
  const parts = text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  return html`${parts.map((p) => html`<p>${p}</p>`)}`;
}

/**
 * Plain text with a few simple marks, escaped. For the texts that the owners
 * write in the back office:
 * - a blank line starts a new paragraph, and a line break stays a line break
 * - a line "## Title" is a heading
 * - lines that start with "- " are a list
 */
export function richText(text: string): SafeHtml {
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);
  const out: SafeHtml[] = [];
  for (const block of blocks) {
    let lines = block.split("\n").map((l) => l.trim());
    while (lines.length > 0 && lines[0]!.startsWith("## ")) {
      out.push(html`<h2>${lines[0]!.slice(3).trim()}</h2>`);
      lines = lines.slice(1);
    }
    if (lines.length === 0) continue;
    if (lines.every((l) => l.startsWith("- "))) {
      out.push(html`<ul>${lines.map((l) => html`<li>${l.slice(2).trim()}</li>`)}</ul>`);
    } else {
      out.push(html`<p>${lines.map((l, i) => html`${i > 0 ? html`<br>` : ""}${l}`)}</p>`);
    }
  }
  return html`${out}`;
}
