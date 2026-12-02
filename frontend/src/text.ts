// All shared wording of the store (Czech).
import { ApiError, Kind, OrderStatus } from "./api";

export const KIND_LABELS: Record<Kind, string> = {
  green: "Zelené čaje",
  black: "Černé čaje",
  oolong: "Oolongy",
  herbal: "Bylinné čaje",
  teapot: "Konvičky",
  cup: "Šálky",
};
export const KIND_ONE: Record<Kind, string> = {
  green: "Zelený čaj",
  black: "Černý čaj",
  oolong: "Oolong",
  herbal: "Bylinný čaj",
  teapot: "Konvička",
  cup: "Šálek",
};
export const KINDS = Object.keys(KIND_LABELS) as Kind[];
export const isTea = (kind: Kind) => kind !== "teapot" && kind !== "cup";

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: "Čeká na platbu",
  paid: "Nové (zaplacené)",
  shipped: "Odeslané",
  cancelled: "Zrušené",
};

const ERRORS: Record<string, string> = {
  offline: "Nepodařilo se spojit s obchodem. Zkontrolujte připojení a zkuste to znovu.",
  server: "Něco se pokazilo. Zkuste to prosím znovu.",
  not_found: "Tohle jsme nenašli.",
  invalid: "Zkontrolujte prosím vyplněné údaje.",
  basket_changed: "Něco z košíku už není k dispozici. Zkontrolujte košík.",
  price_changed: "Cena se mezitím změnila. Zkontrolujte prosím novou částku a objednejte znovu.",
  checkout_already_used: "Tato objednávka už byla odeslána. Zkuste to prosím znovu.",
  payment_unavailable: "Platební brána teď neodpovídá. Nic jste nezaplatili, zkuste to za chvíli.",
  wrong_login: "Nesprávný e-mail nebo heslo.",
  too_many_attempts: "Příliš mnoho pokusů. Počkejte 15 minut.",
  not_signed_in: "Přihlaste se prosím znovu.",
  wrong_sizes: "Čaj musí mít všechny tři velikosti.",
  kind_change_not_allowed: "Z čaje nelze udělat konvičku ani šálek a naopak.",
  stock_changed:
    "Zásoba se mezitím změnila (někdo nakoupil). Nic se neuložilo. Načtěte stránku znovu a upravte ji.",
  photo_required: "Do obchodu lze dát jen zboží s fotkou.",
  photo_invalid: "Soubor není fotka ve formátu JPG, PNG nebo WebP.",
  photo_too_big: "Fotka je příliš velká (nejvýše 10 MB).",
  order_not_paid: "Odeslat lze jen zaplacenou objednávku.",
};

const FIELDS: Record<string, string> = {
  name: "jméno",
  email: "e-mail",
  street: "ulice a číslo",
  city: "obec",
  postcode: "PSČ",
  description: "popis",
  price: "cena",
  stock: "zásoba",
  quantity: "počet kusů",
};

export function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return ERRORS.server;
  const fields = error.fields.map((f) => FIELDS[f]).filter(Boolean);
  if (error.code === "invalid" && fields.length) return `Zkontrolujte prosím: ${fields.join(", ")}.`;
  return ERRORS[error.code] ?? ERRORS.server;
}

const whole = new Intl.NumberFormat("cs-CZ", { style: "currency", currency: "CZK", maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("cs-CZ", { style: "currency", currency: "CZK" });
/** Amounts are whole haléře everywhere; this is the only place they become crowns. */
export const money = (halere: number) => (halere % 100 ? cents : whole).format(halere / 100);

/** "149" or "149,50" in crowns to haléře; null when it is not a price. */
export function parseCrowns(text: string): number | null {
  const match = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(text.replace(/\s/g, ""));
  if (!match) return null;
  const halere = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return halere > 0 ? halere : null;
}

export const sizeLabel = (size: number | null | undefined) => (size ? `${size} g` : "");
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("cs-CZ", { dateStyle: "medium", timeStyle: "short" });
