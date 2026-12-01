// The page for an unknown path (contracts/store-page.md → Not-found page).
import { html } from 'hono/html';
import { type Html, renderLayout } from './layout.ts';

export function renderNotFoundPage(): Html {
  return renderLayout({
    title: 'Kettlebird — page not found',
    main: html`<p>This page does not exist.</p>
<p><a href="/">Go to the store</a></p>`,
  });
}
