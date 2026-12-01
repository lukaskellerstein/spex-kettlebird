import { t } from './texts.ts';

const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Makes text safe to put inside HTML. */
export function esc(text: string | number): string {
  return String(text).replace(/[&<>"']/g, (c) => escapes[c]!);
}

/** A whole HTML page in Czech. `body` must already be safe HTML. */
export function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { margin: 0; font-family: system-ui, sans-serif; color: #2b2622; background: #faf7f2; }
  header, main { max-width: 64rem; margin: 0 auto; padding: 1rem; }
  header { border-bottom: 1px solid #e4dccf; }
  header a { color: inherit; text-decoration: none; }
  header h1 { margin: 0; }
  header p { margin: .25rem 0 0; color: #6b6258; }
</style>
</head>
<body>
<header><a href="/"><h1>${esc(t.storeName)}</h1></a><p>${esc(t.storeTagline)}</p></header>
<main>
${body}
</main>
</body>
</html>
`;
}
