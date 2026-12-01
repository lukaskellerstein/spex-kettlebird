import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export type Email = {
  to: string;
  subject: string;
  /** Plain text body. */
  text: string;
  /** Short word for the file name, for example "confirmation". */
  tag: string;
  /** Plain text files that go with the email, for example the terms. */
  attachments?: { filename: string; text: string }[];
};

/**
 * The one interface for outgoing email. Today the store writes each email as
 * a file (OutboxMailer). A real mail service (SMTP, or an API) can implement
 * the same interface later.
 */
export interface Mailer {
  send(email: Email): Promise<void>;
}

/** Writes every email as an .eml file into a folder. Any mail program can open the file. */
export class OutboxMailer implements Mailer {
  readonly #dir: string;
  readonly #from: string;
  readonly #fromName: string;

  constructor(options: { dir: string; from: string; fromName: string }) {
    this.#dir = options.dir;
    this.#from = options.from;
    this.#fromName = options.fromName;
  }

  async send(email: Email): Promise<void> {
    if (/[\r\n]/.test(email.to)) throw new Error('Invalid recipient');
    await fs.mkdir(this.#dir, { recursive: true });
    const date = new Date();
    const domain = this.#from.split('@')[1] ?? 'localhost';
    const message = [
      `From: ${encodeHeader(this.#fromName)} <${this.#from}>`,
      `To: ${email.to}`,
      `Subject: ${encodeHeader(email.subject)}`,
      `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
      `Message-ID: <${crypto.randomUUID()}@${domain}>`,
      'MIME-Version: 1.0',
      ...body(email),
    ].join('\r\n');

    const stamp = date.toISOString().replace(/[:.]/g, '-');
    const safeTag = email.tag.replace(/[^a-zA-Z0-9-]/g, '_');
    const name = `${stamp}_${safeTag}_${crypto.randomBytes(3).toString('hex')}.eml`;
    const tmp = path.join(this.#dir, `.${name}.tmp`);
    await fs.writeFile(tmp, message, 'utf8');
    await fs.rename(tmp, path.join(this.#dir, name));
  }
}

const crlf = (text: string) => text.replace(/\r?\n/g, '\r\n');

/** Content headers and body. With attachments, a multipart/mixed message (RFC 2046). */
function body(email: Email): string[] {
  const textPart = ['Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', crlf(email.text)];
  if (!email.attachments?.length) return textPart;
  const boundary = `kb-${crypto.randomBytes(12).toString('hex')}`;
  const lines = [`Content-Type: multipart/mixed; boundary="${boundary}"`, '', `--${boundary}`, ...textPart];
  for (const a of email.attachments) {
    if (!/^[\w.-]+$/.test(a.filename)) throw new Error(`Attachment name must be plain ASCII: ${a.filename}`);
    const base64 = Buffer.from(crlf(a.text), 'utf8').toString('base64');
    lines.push(
      `--${boundary}`,
      `Content-Type: text/plain; charset=utf-8; name="${a.filename}"`,
      `Content-Disposition: attachment; filename="${a.filename}"`,
      'Content-Transfer-Encoding: base64',
      '',
      ...(base64.match(/.{1,76}/g) ?? []),
    );
  }
  lines.push(`--${boundary}--`, '');
  return lines;
}

/**
 * RFC 2047: a header with non-ASCII letters (č, ř, …) must be encoded.
 * One encoded word holds at most 75 characters, so long text is split.
 */
export function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  const chunks: string[] = [];
  let chunk = '';
  for (const ch of value) {
    if (Buffer.byteLength(chunk + ch, 'utf8') > 45) {
      chunks.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map((c) => `=?UTF-8?B?${Buffer.from(c, 'utf8').toString('base64')}?=`).join('\r\n ');
}
