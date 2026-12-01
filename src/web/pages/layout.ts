// The page frame of every page (contracts/store-page.md → Page frame).
// HTML is built only with `html` from hono/html, which escapes every value.
// Never use the `raw` helper on product data (tests/unit/html-safety.test.ts).
import { html } from 'hono/html';
import type { HtmlEscapedString } from 'hono/utils/html';

export type Html = HtmlEscapedString | Promise<HtmlEscapedString>;

export function renderLayout({ title, main }: { title: string; main: Html }): Html {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="/static/styles.css">
</head>
<body>
<header>
<h1>Kettlebird</h1>
<p>Loose-leaf tea, teapots and cups.</p>
</header>
<main>
${main}
</main>
</body>
</html>
`;
}
