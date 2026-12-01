import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const VISITOR_LEFT = new Set(['ERR_STREAM_PREMATURE_CLOSE', 'ERR_STREAM_UNABLE_TO_PIPE']);

/**
 * Finds the file for a URL path in `root`. Returns null for anything that is
 * not a plain file of a known type in `root`, so `..` cannot reach out.
 */
export function resolveStatic(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const file = path.resolve(root, '.' + path.posix.normalize(decoded));
  if (!file.startsWith(path.resolve(root) + path.sep)) return null;
  if (!(path.extname(file).toLowerCase() in TYPES)) return null;
  return file;
}

/** Sends a file from `root`. Returns false if there is no such file. */
export async function serveStatic(
  root: string,
  urlPath: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const file = resolveStatic(root, urlPath);
  if (!file) return false;
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(file);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;

  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file).toLowerCase()],
    'Content-Length': stat.size,
    'Cache-Control': 'public, max-age=300',
  });
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  try {
    await pipeline(fs.createReadStream(file), res);
  } catch (error) {
    // The visitor left before the file was sent. That is not an error.
    if (!VISITOR_LEFT.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
  }
  return true;
}
