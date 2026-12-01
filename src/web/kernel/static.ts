// Static files at /static/<name> (AD-3), read once at startup and served from
// memory: a request never touches the disk.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { respond } from './respond.ts';
import type { Router } from './router.ts';

export type StaticFilesOptions = {
  dir: string;
};

type StaticFile = { body: Uint8Array; contentType: string; etag: string };

const staticFileName = /^[a-z0-9][a-z0-9-]*\.(css|js)$/;

const contentTypes: Record<string, string> = {
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
};

const staticHeaders = {
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
};

// Loads every file in `dir`: dotfiles are skipped, and any other name that is
// not a lowercase kebab-case .css or .js file (a folder included) throws.
export function registerStaticFiles(router: Router, { dir }: StaticFilesOptions): void {
  const files = new Map<string, StaticFile>();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const extension = staticFileName.exec(entry.name)?.[1];
    const contentType = extension === undefined ? undefined : contentTypes[extension];
    if (contentType === undefined || !entry.isFile()) {
      throw new Error(`static file name must match ${String(staticFileName)} and be a file: ${entry.name}`);
    }
    const body = readFileSync(path.join(dir, entry.name));
    const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 16)}"`;
    files.set(entry.name, { body, contentType, etag });
  }

  router.get(
    '/static/:name',
    ({ params }) => {
      const file = files.get(params.name ?? '');
      if (file === undefined) return respond.notFound();
      return respond.file(file.body, { contentType: file.contentType, etag: file.etag, headers: staticHeaders });
    },
    { label: 'system' },
  );
}
