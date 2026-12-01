// The one mail interface of the store (spec 002, A11 and D2). A real mail service can
// replace the outbox mailer later by implementing this interface.

export type Mail = {
  /** For example "Kettlebird <obchod@example.cz>". */
  from: string;
  to: string;
  subject: string;
  /** Plain text. Lines end with "\n". */
  text: string;
};

export interface Mailer {
  send(mail: Mail): Promise<void>;
}
