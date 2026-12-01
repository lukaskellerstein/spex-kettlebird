import net from 'node:net';
import tls from 'node:tls';
import type { Config, SmtpConfig } from '../config.ts';
import { buildMessage, FallbackMailer, OutboxMailer, type Email, type Mailer } from './mailer.ts';

/**
 * The outbox when SMTP is not set up. With SMTP, each email goes to the mail
 * server, and only an email that fails lands in the outbox.
 */
export function createMailer(config: Config): Mailer {
  const sender = { from: config.shopEmail, fromName: config.shopName };
  const outbox = new OutboxMailer({ dir: config.outboxDir, ...sender });
  if (!config.smtp) return outbox;
  return new FallbackMailer(new SmtpMailer({ ...config.smtp, ...sender }), outbox);
}

/**
 * Sends email through an SMTP server (RFC 5321), for example the one of the
 * mail hosting or of a sending service. One connection per email: the store
 * sends a few emails a day, so this is simple and enough.
 */
export class SmtpMailer implements Mailer {
  readonly options: SmtpConfig & { from: string; fromName: string; timeoutMs?: number };

  constructor(options: SmtpConfig & { from: string; fromName: string; timeoutMs?: number }) {
    this.options = options;
  }

  async send(email: Email): Promise<void> {
    const message = buildMessage(email, this.options);
    const session = await SmtpSession.open(this.options);
    try {
      await session.deliver(this.options.from, email.to, message);
    } finally {
      session.close();
    }
  }
}

type Reply = { code: number; text: string };

class SmtpSession {
  #socket: net.Socket;
  #buffer = '';
  #lines: string[] = [];
  #error: Error | null = null;
  #wake: (() => void) | null = null;
  readonly #options: SmtpConfig & { timeoutMs?: number };

  private constructor(socket: net.Socket, options: SmtpConfig & { timeoutMs?: number }) {
    this.#options = options;
    this.#socket = socket;
    this.#listen(socket);
  }

  static async open(options: SmtpConfig & { timeoutMs?: number }): Promise<SmtpSession> {
    const { host, port } = options;
    const socket =
      options.security === 'tls' ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
    socket.setTimeout(options.timeoutMs ?? 30_000, () => socket.destroy(new Error(`SMTP ${host}:${port} timed out`)));
    await new Promise<void>((resolve, reject) => {
      socket.once(options.security === 'tls' ? 'secureConnect' : 'connect', resolve);
      socket.once('error', reject);
    });
    return new SmtpSession(socket, options);
  }

  async deliver(from: string, to: string, message: string): Promise<void> {
    await this.#command(null, [220]);
    let features = await this.#hello();
    if (this.#options.security === 'starttls') {
      if (!/^STARTTLS$/im.test(features)) throw new Error('The SMTP server does not offer STARTTLS');
      await this.#command('STARTTLS', [220]);
      await this.#startTls();
      features = await this.#hello();
    }
    if (this.#options.user) {
      if (!/^AUTH\b.*\bPLAIN\b/im.test(features)) throw new Error('The SMTP server does not offer AUTH PLAIN');
      const token = Buffer.from(`\0${this.#options.user}\0${this.#options.password}`, 'utf8').toString('base64');
      await this.#command(`AUTH PLAIN ${token}`, [235], 'AUTH PLAIN');
    }
    const eightBit = /^8BITMIME$/im.test(features) ? ' BODY=8BITMIME' : '';
    await this.#command(`MAIL FROM:<${from}>${eightBit}`, [250]);
    await this.#command(`RCPT TO:<${to}>`, [250, 251]);
    await this.#command('DATA', [354]);
    // A line that starts with "." gets one more ".", so it cannot end the message early.
    const data = message.replace(/^\./gm, '..');
    await this.#command(`${data}${data.endsWith('\r\n') ? '' : '\r\n'}.`, [250], 'message');
    await this.#command('QUIT', [221]).catch(() => {});
  }

  close(): void {
    this.#socket.destroy();
  }

  async #hello(): Promise<string> {
    return (await this.#command(`EHLO ${this.#options.helloName}`, [250])).text;
  }

  async #startTls(): Promise<void> {
    const plain = this.#socket;
    plain.removeAllListeners('data');
    const secure = tls.connect({ socket: plain, servername: this.#options.host });
    await new Promise<void>((resolve, reject) => {
      secure.once('secureConnect', resolve);
      secure.once('error', reject);
    });
    this.#socket = secure;
    this.#listen(secure);
  }

  #listen(socket: net.Socket): void {
    socket.on('data', (chunk: Buffer) => {
      this.#buffer += chunk.toString('utf8');
      let end: number;
      while ((end = this.#buffer.indexOf('\n')) >= 0) {
        this.#lines.push(this.#buffer.slice(0, end).replace(/\r$/, ''));
        this.#buffer = this.#buffer.slice(end + 1);
      }
      this.#wake?.();
    });
    const fail = (err: Error) => {
      this.#error ??= err;
      this.#wake?.();
    };
    socket.on('error', fail);
    socket.on('close', () => fail(new Error('The SMTP server closed the connection')));
  }

  async #line(): Promise<string> {
    while (this.#lines.length === 0) {
      if (this.#error) throw this.#error;
      await new Promise<void>((resolve) => (this.#wake = resolve));
      this.#wake = null;
    }
    return this.#lines.shift()!;
  }

  /** A reply can have many lines: "250-…" goes on, "250 …" is the last one. */
  async #reply(): Promise<Reply> {
    const lines: string[] = [];
    for (;;) {
      const line = await this.#line();
      if (!/^\d{3}([ -]|$)/.test(line)) throw new Error(`Not an SMTP reply: ${line.slice(0, 80)}`);
      lines.push(line.slice(4));
      if (line[3] !== '-') return { code: Number(line.slice(0, 3)), text: lines.join('\n') };
    }
  }

  /** Sends one line (or the greeting, when null) and checks the reply code. `shown` hides secrets in errors. */
  async #command(line: string | null, expect: number[], shown = line ?? 'greeting'): Promise<Reply> {
    if (line !== null) this.#socket.write(`${line}\r\n`);
    const reply = await this.#reply();
    if (!expect.includes(reply.code)) throw new Error(`SMTP ${shown}: ${reply.code} ${reply.text}`);
    return reply;
  }
}
