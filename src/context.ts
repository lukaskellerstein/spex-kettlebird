import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import type { Logger } from "./log.ts";
import type { PaymentProvider } from "./payments/types.ts";
import type { MailSender } from "./email/transport.ts";
import type { Order } from "./orders.ts";

/** Everything the app needs from outside. Tests pass in fakes. */
export type Deps = {
  db: Db;
  config: Config;
  clock: () => Date;
  payments: PaymentProvider;
  mail: MailSender;
  log: Logger;
};

export type AdminSession = {
  sessionId: string;
  userId: number;
  name: string;
  email: string;
  csrfToken: string;
};

/** One request. */
export type Ctx = {
  req: Request;
  url: URL;
  ip: string;
  cookies: Map<string, string>;
  deps: Deps;
  /** Set-Cookie values to add to the response. */
  setCookies: string[];
  admin: AdminSession | null;
  /** The customer's last checkout, which this request found placed and took out of the basket. */
  placedOrder: Order | null;
  /**
   * A placed order that left the basket in this request, or in the form post just before it.
   * The page tells the customer, so they know why the basket changed.
   */
  placedNotice: Order | null;
};
