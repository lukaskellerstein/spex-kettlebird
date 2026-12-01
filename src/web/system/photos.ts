// Photos served from the data file at /photos/<id>-<hash8>.<ext> (AD-21).

import type { ImageType, PhotoRef } from '../../catalog/index.ts';
import { getPhoto } from '../../catalog/index.ts';
import type { Db } from '../../db/index.ts';
import type { Router } from '../kernel/index.ts';
import { respond } from '../kernel/index.ts';

const extensions: Record<ImageType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const photoFileName = /^([1-9][0-9]{0,15})-([0-9a-f]{8})\.(jpg|png|webp)$/;

// A photo's URL changes whenever its bytes do, so browsers may keep it forever.
const photoHeaders = {
  'Cache-Control': 'public, max-age=31536000, immutable',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
};

// The one place the photo URL format lives; the shop links photos through it.
export function photoUrl(photo: PhotoRef): string {
  return `/photos/${photo.id}-${photo.sha256.slice(0, 8)}.${extensions[photo.contentType]}`;
}

export type PhotoRoutesDeps = { db: Db };

// Serves a photo whatever its product's visibility; a wrong hash, an unknown
// id or a wrong extension answers 404.
export function registerPhotoRoutes(router: Router, { db }: PhotoRoutesDeps): void {
  router.get(
    '/photos/:file',
    ({ params }) => {
      const match = photoFileName.exec(params.file ?? '');
      if (match === null) return respond.notFound();
      const [, id = '', hash8 = '', extension = ''] = match;
      const photo = getPhoto(db, Number(id));
      if (photo === undefined || !photo.sha256.startsWith(hash8) || extensions[photo.contentType] !== extension) {
        return respond.notFound();
      }
      return respond.file(photo.bytes, { contentType: photo.contentType, headers: photoHeaders });
    },
    { label: 'system' },
  );
}
