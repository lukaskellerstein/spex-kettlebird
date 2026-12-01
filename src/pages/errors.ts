import { html } from '../html.ts';
import { renderPage } from './layout.ts';

function renderMessage(title: string, heading: string, text: string): string {
  return renderPage(
    `${title} — Kettlebird`,
    html`<header class="site-header"><div class="wrap"><p class="brand"><a href="/">Kettlebird</a></p></div></header>
<main class="wrap message">
<h1>${heading}</h1>
<p>${text}</p>
<p><a href="/">Back to the tea</a></p>
</main>`,
  );
}

export function renderNotFoundPage(): string {
  return renderMessage('Page not found', 'Page not found', 'There is no page at this address.');
}

/** The 500 page. It never shows details: they go to the console of the store. */
export function renderErrorPage(): string {
  return renderMessage('Something went wrong', 'Something went wrong', 'Please try again in a moment.');
}

export function renderMethodNotAllowedPage(): string {
  return renderMessage('Not allowed', 'Not allowed', 'This page can only be read.');
}
