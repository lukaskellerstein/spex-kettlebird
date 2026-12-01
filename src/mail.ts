// Email outbox. Code that wants to send an email writes a row into `emails`
// (in the same transaction as the change it reports). The Mailer sends the
// rows in the background and tries again later if the mail server fails.

import nodemailer from 'nodemailer';
import { type Db, now } from './db.ts';

export interface Mail {
  from: string;
  replyTo?: string;
  to: string;
  subject: string;
  text: string;
}

export interface MailTransport {
  send(mail: Mail): Promise<void>;
}

export function smtpTransport(url: string): MailTransport {
  const t = nodemailer.createTransport(url);
  return {
    async send(mail) {
      await t.sendMail(mail);
    },
  };
}

/** For development: prints each email to the log instead of sending it. */
export function logTransport(): MailTransport {
  return {
    async send(mail) {
      console.log(`\n----- email (not sent: SMTP_URL is empty) -----\nTo: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n-----\n`);
    },
  };
}

/** For tests: keeps the emails in a list. */
export function memoryTransport(): MailTransport & { sent: Mail[]; failNext: number } {
  const t = {
    sent: [] as Mail[],
    failNext: 0,
    async send(mail: Mail) {
      if (t.failNext > 0) {
        t.failNext--;
        throw new Error('test: mail server is down');
      }
      t.sent.push(mail);
    },
  };
  return t;
}

export const MAX_ATTEMPTS = 12;

export interface EmailRow {
  id: number;
  order_id: number | null;
  kind: string;
  to_addr: string;
  subject: string;
  body: string;
  created_at: string;
  attempts: number;
  next_attempt_at: string;
  sent_at: string | null;
  last_error: string;
}

export function enqueueEmail(
  db: Db,
  email: { orderId: number | null; kind: string; to: string; subject: string; body: string },
): void {
  const t = now();
  db.run(
    `INSERT INTO emails (order_id, kind, to_addr, subject, body, created_at, next_attempt_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    email.orderId,
    email.kind,
    email.to,
    email.subject,
    email.body,
    t,
    t,
  );
}

export function emailsForOrder(db: Db, orderId: number): EmailRow[] {
  return db.all<EmailRow>('SELECT * FROM emails WHERE order_id = ? ORDER BY id', orderId);
}

/** Send now, or soon, an email that gave up after too many tries. */
export function retryEmail(db: Db, id: number): void {
  db.run(`UPDATE emails SET attempts = 0, next_attempt_at = ? WHERE id = ? AND sent_at IS NULL`, now(), id);
}

export class Mailer {
  private readonly db: Db;
  private readonly transport: MailTransport;
  private readonly from: string;
  private readonly replyTo: string;
  private running: Promise<void> | null = null;
  private again = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(db: Db, transport: MailTransport, from: string, replyTo: string) {
    this.db = db;
    this.transport = transport;
    this.from = from;
    this.replyTo = replyTo;
  }

  /** Sends all emails that are due. Safe to call at any time. */
  kick(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.sendDue();
        } while (this.again);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async sendDue(): Promise<void> {
    const due = this.db.all<EmailRow>(
      `SELECT * FROM emails WHERE sent_at IS NULL AND attempts < ? AND next_attempt_at <= ? ORDER BY id LIMIT 20`,
      MAX_ATTEMPTS,
      now(),
    );
    for (const e of due) {
      try {
        await this.transport.send({ from: this.from, replyTo: this.replyTo, to: e.to_addr, subject: e.subject, text: e.body });
        this.db.run('UPDATE emails SET sent_at = ?, attempts = attempts + 1, last_error = ? WHERE id = ?', now(), '', e.id);
      } catch (err) {
        // Wait 2, 4, 8 ... minutes, at most 6 hours, before the next try.
        const waitMin = Math.min(2 ** (e.attempts + 1), 360);
        const next = new Date(Date.now() + waitMin * 60_000).toISOString();
        const message = err instanceof Error ? err.message : String(err);
        this.db.run(
          'UPDATE emails SET attempts = attempts + 1, next_attempt_at = ?, last_error = ? WHERE id = ?',
          next,
          message.slice(0, 500),
          e.id,
        );
        console.error(`email ${e.id} to ${e.to_addr} failed (try ${e.attempts + 1}): ${message}`);
      }
    }
  }

  start(everyMs = 30_000): void {
    void this.kick();
    this.timer = setInterval(() => void this.kick(), everyMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
}
