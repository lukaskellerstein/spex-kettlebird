// The page when the store cannot read its data (FR-016, contracts/store-page.md → Closed page).
// It shows no error text, no stack trace, no file path, and no SQL.
import { html } from 'hono/html';
import { storeClosed } from '../../messages.ts';
import { type Html, renderLayout } from './layout.ts';

export function renderClosedPage(): Html {
  return renderLayout({
    title: 'Kettlebird — closed for a moment',
    main: html`<p class="closed">${storeClosed()}</p>`,
  });
}
