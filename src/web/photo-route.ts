// GET /photos/:id (contracts/http-routes.md, FR-013, research R13).
// With no browser JavaScript, the server is the place to swap a photo that
// cannot load for the placeholder.
import fs from 'node:fs';
import type { Context } from 'hono';
import type { CatalogStore } from '../db/catalog-store.ts';

const PLACEHOLDER = fs.readFileSync(new URL('../../public/placeholder.svg', import.meta.url));

/** A product id: a whole number from 1, with no leading 0. */
const PRODUCT_ID = /^[1-9][0-9]*$/;

export function photoHandler(store: CatalogStore) {
  return (c: Context): Response => {
    const idText = c.req.param('id') ?? '';
    if (PRODUCT_ID.test(idText)) {
      try {
        const photo = store.getPhoto(Number(idText));
        if (photo) {
          return c.body(new Uint8Array(photo.bytes), 200, {
            'Content-Type': photo.mimeType,
            'Cache-Control': 'public, max-age=300',
          });
        }
      } catch (error) {
        console.error(error);
      }
    }
    // no-store, so a real photo shows as soon as it can load.
    return c.body(new Uint8Array(PLACEHOLDER), 200, {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'no-store',
    });
  };
}
