// All settings come from environment variables (or the .env file).
// See .env.example for every setting and what it means.

export type PaymentConfig =
  | { provider: "fake" }
  | { provider: "stripe"; secretKey: string; webhookSecret: string };

export type MailConfig = { transport: "log" } | { transport: "smtp"; url: string };

export type Config = {
  production: boolean;
  port: number;
  host: string;
  baseUrl: string;
  databasePath: string;
  shopName: string;
  currency: string;
  locale: string;
  country: string;
  payment: PaymentConfig;
  mail: MailConfig;
  mailFrom: string;
  shopNotifyEmail: string | null;
  trustProxy: boolean;
  /** How long an unpaid order keeps its stock. Stripe needs at least 30 minutes. */
  orderHoldMinutes: number;
};

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const production = env.NODE_ENV === "production";
  const port = Number(env.PORT ?? 3000);
  const baseUrl = (env.BASE_URL ?? `http://localhost:${port}`).replace(/\/+$/, "");

  const providerName = env.PAYMENT_PROVIDER ?? (production ? "stripe" : "fake");
  let payment: PaymentConfig;
  if (providerName === "stripe") {
    payment = {
      provider: "stripe",
      secretKey: required(env, "STRIPE_SECRET_KEY"),
      webhookSecret: required(env, "STRIPE_WEBHOOK_SECRET"),
    };
  } else if (providerName === "fake") {
    if (production) {
      throw new ConfigError("PAYMENT_PROVIDER=fake is not allowed when NODE_ENV=production. Use stripe.");
    }
    payment = { provider: "fake" };
  } else {
    throw new ConfigError(`Unknown PAYMENT_PROVIDER "${providerName}". Use "stripe" or "fake".`);
  }

  const transport = env.MAIL_TRANSPORT ?? (production ? "smtp" : "log");
  let mail: MailConfig;
  if (transport === "smtp") {
    mail = { transport: "smtp", url: required(env, "SMTP_URL") };
  } else if (transport === "log") {
    mail = { transport: "log" };
  } else {
    throw new ConfigError(`Unknown MAIL_TRANSPORT "${transport}". Use "smtp" or "log".`);
  }

  if (production && !baseUrl.startsWith("https://")) {
    throw new ConfigError("BASE_URL must start with https:// when NODE_ENV=production.");
  }

  const holdMinutes = Number(env.ORDER_HOLD_MINUTES ?? 40);
  if (!Number.isFinite(holdMinutes) || holdMinutes < 31 || holdMinutes > 23 * 60) {
    throw new ConfigError("ORDER_HOLD_MINUTES must be between 31 and 1380.");
  }

  const shopName = env.SHOP_NAME ?? "Kettlebird";
  return {
    production,
    port,
    host: env.HOST ?? (production ? "0.0.0.0" : "127.0.0.1"),
    baseUrl,
    databasePath: env.DATABASE_PATH ?? "data/kettlebird.db",
    shopName,
    currency: (env.CURRENCY ?? "CZK").toUpperCase(),
    locale: env.LOCALE ?? "cs-CZ",
    country: env.SHOP_COUNTRY ?? "Czechia",
    payment,
    mail,
    mailFrom: env.MAIL_FROM ?? `${shopName} <shop@example.com>`,
    shopNotifyEmail: env.SHOP_NOTIFY_EMAIL || null,
    trustProxy: env.TRUST_PROXY === "1" || env.TRUST_PROXY === "true",
    orderHoldMinutes: holdMinutes,
  };
}

function required(env: Record<string, string | undefined>, name: string): string {
  const v = env[name];
  if (!v) throw new ConfigError(`${name} is not set.`);
  return v;
}
