import type { SafeHtml } from '../kernel/index.ts';
import { html } from '../kernel/index.ts';
import { shopText } from './text.ts';

export type ShopLayoutOptions = {
  title: string;
  main: SafeHtml;
  // The test-mode banner slot; E02 fills it.
  banner?: SafeHtml;
  // The footer's legal-links slot; E02 fills it.
  legalLinks?: SafeHtml;
};

export function shopLayout({ title, main, banner, legalLinks }: ShopLayoutOptions): SafeHtml {
  return html`<!doctype html>
<html lang=${shopText.lang}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | ${shopText.storeName}</title>
<link rel="stylesheet" href="/static/shop.css">
</head>
<body>
${banner}
<header>
<a href="/">${shopText.storeName}</a>
</header>
<main>
${main}
</main>
<footer>
${legalLinks}
</footer>
</body>
</html>
`;
}

export function notFoundPage(): SafeHtml {
  return shopLayout({
    title: shopText.notFoundTitle,
    main: html`<h1>${shopText.notFoundTitle}</h1>
<p>${shopText.notFoundBody}</p>
<p><a href="/">${shopText.backToShop}</a></p>`,
  });
}

// Shows the error id only: never the error's message or stack.
export function errorPage(errorId: string): SafeHtml {
  return shopLayout({
    title: shopText.errorTitle,
    main: html`<h1>${shopText.errorTitle}</h1>
<p>${shopText.errorBody}</p>
<p>${shopText.errorIdLabel}: <code>${errorId}</code></p>
<p><a href="/">${shopText.backToShop}</a></p>`,
  });
}
