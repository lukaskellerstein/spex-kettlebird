import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';

export function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(html);
}

/** A request the app cannot read: the answer is 400. */
export class BadRequest extends Error {}

/** Reads a posted form. A body above `limit` bytes is refused. */
export async function readForm(req: IncomingMessage, limit = 10_000): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).byteLength;
    if (size > limit) throw new BadRequest('form too large');
    chunks.push(chunk as Buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

/**
 * Reads a request body of at most `limit` bytes. A bigger body is still read to its end,
 * so the browser gets the answer, but it is dropped: the result is undefined.
 */
export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer<ArrayBuffer> | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).byteLength;
    if (size <= limit) chunks.push(chunk as Buffer);
  }
  return size > limit ? undefined : Buffer.concat(chunks);
}

/** A file of a multipart form. */
export type Upload = { bytes: Uint8Array; filename: string };

/**
 * Reads a posted form, urlencoded or multipart/form-data. The files of a multipart form go
 * to `files`. A multipart body over `limit` bytes gives undefined.
 */
export async function readAnyForm(
  req: IncomingMessage,
  limit: number,
): Promise<{ form: URLSearchParams; files: Map<string, Upload> } | undefined> {
  const type = req.headers['content-type'] ?? '';
  if (!/^multipart\/form-data;/i.test(type)) return { form: await readForm(req), files: new Map() };
  const body = await readBody(req, limit);
  if (!body) return undefined;
  let parsed: FormData;
  try {
    parsed = await new Response(body, { headers: { 'Content-Type': type } }).formData();
  } catch {
    throw new BadRequest('multipart form');
  }
  const form = new URLSearchParams();
  const files = new Map<string, Upload>();
  for (const [name, value] of parsed) {
    if (typeof value === 'string') form.append(name, value);
    else files.set(name, { bytes: new Uint8Array(await value.arrayBuffer()), filename: value.name });
  }
  return { form, files };
}

/** The value of one cookie of the request. */
export function cookieOf(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/** 303 See Other: after a form, the browser loads `location` with GET. */
export function redirect(res: ServerResponse, location: string, headers: OutgoingHttpHeaders = {}): void {
  res.writeHead(303, { ...headers, Location: location, 'Content-Length': 0 });
  res.end();
}
