import { html } from '../html.ts';
import { renderPage } from './layout.ts';

type Link = { href: string; label: string };

const TO_CATALOG: Link = { href: '/', label: 'Back to the tea' };
const TO_BASKET: Link = { href: '/basket', label: 'Back to your basket' };

function renderMessage(title: string, heading: string, text: string, link: Link = TO_CATALOG): string {
  return renderPage(
    `${title} — Kettlebird`,
    html`<header class="site-header"><div class="wrap"><p class="brand"><a href="/">Kettlebird</a></p></div></header>
<main class="wrap message">
<h1>${heading}</h1>
<p>${text}</p>
<p><a href="${link.href}">${link.label}</a></p>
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

/** 405 on a basket change address: only the forms of the store post there. */
export function renderBasketMethodPage(): string {
  return renderMessage('Not allowed', 'Not allowed', 'Use the buttons in the store to change the basket.', TO_BASKET);
}

/** 400: a basket change with no product, an unknown product, or a bad amount. */
export function renderBadBasketRequestPage(): string {
  return renderMessage(
    'Basket not changed',
    'The basket did not change',
    'Something in the form was missing or not right. The basket did not change.',
    TO_BASKET,
  );
}

/** 403: a basket change that did not come from a page of this store. */
export function renderForeignFormPage(): string {
  return renderMessage(
    'Not allowed',
    'Not allowed',
    'The basket can change only from the pages of this store. The basket did not change.',
  );
}

/** 413: a basket form that is too large. */
export function renderFormTooLargePage(): string {
  return renderMessage(
    'Form too large',
    'The form was too large',
    'The form was too large for the store. The basket did not change.',
    TO_BASKET,
  );
}
