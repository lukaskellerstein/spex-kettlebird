// All configuration comes from environment variables (arch: Config/secrets).

export function ownerEmails(): string[] {
  return (process.env.OWNER_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isOwnerEmail(email: string): boolean {
  return ownerEmails().includes(email.trim().toLowerCase());
}

export const shop = {
  get name() {
    return process.env.SHOP_NAME ?? "Kettlebird";
  },
  get country() {
    return (process.env.SHOP_COUNTRY ?? "DE").toUpperCase();
  },
  get currency() {
    return (process.env.SHOP_CURRENCY ?? "EUR").toUpperCase();
  },
  get locale() {
    return process.env.SHOP_LOCALE ?? "en-GB";
  },
  get baseUrl() {
    return process.env.APP_URL ?? "http://localhost:3000";
  },
};

export function sessionSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET is required in production");
  }
  return "dev-only-session-secret-change-me";
}
