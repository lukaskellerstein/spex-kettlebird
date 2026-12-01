import nodemailer from "nodemailer";
import type { Logger } from "../log.ts";

export type OutgoingEmail = { from: string; to: string; subject: string; text: string };

export interface MailSender {
  send(mail: OutgoingEmail): Promise<void>;
}

/** For development: print the email to the log instead of sending it. */
export function logSender(log: Logger): MailSender {
  return {
    async send(mail) {
      log.info(`EMAIL to ${mail.to}: ${mail.subject}\n${mail.text}`);
    },
  };
}

/** Send through any SMTP server, for example smtps://user:pass@smtp.example.com:465 */
export function smtpSender(url: string): MailSender {
  const transporter = nodemailer.createTransport(url);
  return {
    async send(mail) {
      await transporter.sendMail({ from: mail.from, to: mail.to, subject: mail.subject, text: mail.text });
    },
  };
}

/** For tests: keep every email in a list. */
export function memorySender(): MailSender & { sent: OutgoingEmail[]; failNext: number } {
  const box = {
    sent: [] as OutgoingEmail[],
    failNext: 0,
    async send(mail: OutgoingEmail) {
      if (box.failNext > 0) {
        box.failNext--;
        throw new Error("SMTP is down (test)");
      }
      box.sent.push(mail);
    },
  };
  return box;
}
