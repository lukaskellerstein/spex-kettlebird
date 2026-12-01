// The parts of the running store that most modules need.

import type { Config } from './config.ts';
import type { Db } from './db.ts';
import type { Formatter } from './format.ts';
import type { Mailer } from './mail.ts';
import type { PaymentProvider } from './payments.ts';

export interface Shop {
  config: Config;
  db: Db;
  fmt: Formatter;
  payments: PaymentProvider;
  mailer: Mailer;
}
