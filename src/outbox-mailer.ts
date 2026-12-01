import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Mail, Mailer } from './mail.ts';

/** A header value in plain ASCII stays. Other text becomes one RFC 2047 word. */
function headerText(value: string): string {
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

/**
 * The only mailer for now (spec 002, D2): it writes each mail as one .eml file into the
 * outbox folder, and sends nothing. Any mail app opens an .eml file.
 */
export class OutboxMailer implements Mailer {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  async send(mail: Mail): Promise<void> {
    for (const [name, value] of Object.entries({ From: mail.from, To: mail.to, Subject: mail.subject })) {
      if (/[\r\n]/.test(value)) throw new Error(`mail header ${name} has a line break`);
    }
    const now = new Date();
    const id = randomBytes(9).toString('base64url');
    const domain = mail.from.match(/@([^>\s]+)/)?.[1] ?? 'localhost';
    const eml = [
      `From: ${mail.from}`,
      `To: ${mail.to}`,
      `Subject: ${headerText(mail.subject)}`,
      `Date: ${now.toUTCString()}`,
      `Message-ID: <${now.getTime()}.${id}@${domain}>`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      mail.text.replace(/\r?\n/g, '\r\n'),
    ].join('\r\n');
    await mkdir(this.dir, { recursive: true });
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    await writeFile(join(this.dir, `${stamp}-${id}.eml`), `${eml}\r\n`, { flag: 'wx' });
  }
}
