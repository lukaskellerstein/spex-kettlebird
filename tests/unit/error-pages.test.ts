// Spec store-catalog: Unknown address. Spec app-runtime: Errors do not show
// internal details (the page side of it).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderErrorPage, renderNotFoundPage } from '../../src/pages/errors.ts';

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
