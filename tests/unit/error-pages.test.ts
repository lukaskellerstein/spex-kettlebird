// Spec store-catalog: Unknown address. Spec app-runtime: Errors do not show
// internal details (the page side of it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  renderBadBasketRequestPage,
  renderBasketMethodPage,
  renderErrorPage,
  renderForeignFormPage,
  renderFormTooLargePage,
  renderNotFoundPage,
} from '../../src/pages/errors.ts';

test('the 404 page says the page is not there and links to the catalog', () => {
  const page = renderNotFoundPage();
  assert.match(page, /<h1>Page not found<\/h1>/);
  assert.match(page, /<a href="\/">/);
});

test('the 500 page says "Something went wrong", with no details', () => {
  const page = renderErrorPage();
  assert.match(page, /<h1>Something went wrong<\/h1>/);
  assert.match(page, /<a href="\/">/);
  assert.doesNotMatch(page, /Error|at |\.ts|\/Users\/|stack/);
});

// Spec basket: Bad basket request; Basket changes come only from the store
// pages. Design D5: the 413 page.

const NO_DETAILS = /Error|at |\.ts|\/Users\/|stack/;

test('the 400 page says the basket did not change, and links to the basket', () => {
  const page = renderBadBasketRequestPage();
  assert.match(page, /<h1>The basket did not change<\/h1>/);
  assert.match(page, /The basket did not change\./);
  assert.match(page, /<a href="\/basket">Back to your basket<\/a>/);
  assert.doesNotMatch(page, NO_DETAILS);
});

test('the 403 page says the basket changes only from the store pages, and links to the catalog', () => {
  const page = renderForeignFormPage();
  assert.match(page, /<h1>Not allowed<\/h1>/);
  assert.match(page, /The basket can change only from the pages of this store\./);
  assert.match(page, /<a href="\/">Back to the tea<\/a>/);
  assert.doesNotMatch(page, NO_DETAILS);
});

test('the 413 page says the form was too large, and links to the basket', () => {
  const page = renderFormTooLargePage();
  assert.match(page, /<h1>The form was too large<\/h1>/);
  assert.match(page, /<a href="\/basket">Back to your basket<\/a>/);
  assert.doesNotMatch(page, NO_DETAILS);
});

test('the 405 page of a basket address points to the buttons in the store', () => {
  const page = renderBasketMethodPage();
  assert.match(page, /<h1>Not allowed<\/h1>/);
  assert.match(page, /Use the buttons in the store to change the basket\./);
  assert.match(page, /<a href="\/basket">/);
});
