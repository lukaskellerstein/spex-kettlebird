// Every string the shop shows (Consistency conventions: page text). Changing
// the store's language is a change to this one file.

import type { CategorySlug } from '../../catalog/index.ts';

const kindNames: Record<CategorySlug, string> = {
  green: 'Green tea',
  black: 'Black tea',
  oolong: 'Oolong tea',
  herbal: 'Herbal tea',
  teaware: 'Teaware',
};

export const shopText = {
  lang: 'en',
  storeName: 'Kettlebird',
  kindNames,
  listingTitle: 'Our teas and teaware',
  inStock: 'In stock',
  outOfStock: 'Out of stock',
  emptyKind: 'Nothing here at the moment. Please check back soon.',
  notFoundTitle: 'Page not found',
  notFoundBody: 'We could not find that page.',
  backToShop: 'Back to the shop',
  errorTitle: 'Something went wrong',
  errorBody: 'Sorry, the store could not show this page. Please try again in a moment.',
  errorIdLabel: 'Error id',
};
