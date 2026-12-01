// Checks of a basket that comes from the browser (research B4). No HTTP, no
// SQL, no schema library. A basket from the browser is input from outside.

/** One line of the stored basket (contracts/browser-storage.md). */
export type StoredLine = { id: number; amount: number; name: string };

export const MAX_LINES = 200;
export const MAX_AMOUNT = 999;
export const MAX_NAME = 200;

export type ParsedBasket = { ok: true; lines: StoredLine[] } | { ok: false };
export type ParsedAdd = { ok: true; lines: StoredLine[]; productId: number } | { ok: false };

function isWhole(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A good line, with only its 3 fields. Else undefined. */
function parseLine(value: unknown): StoredLine | undefined {
  if (!isRecord(value)) return undefined;
  const { id, amount, name } = value;
  if (!isWhole(id, 1, Number.MAX_SAFE_INTEGER)) return undefined;
  if (!isWhole(amount, 1, MAX_AMOUNT)) return undefined;
  if (typeof name !== 'string' || name.length > MAX_NAME) return undefined;
  return { id, amount, name };
}

/**
 * The body of POST /basket/view. A bad line is dropped with no note. Two lines
 * with one id join at the place of the first, amounts added, up to 999 (FR-004).
 */
export function parseBasketBody(value: unknown): ParsedBasket {
  if (!isRecord(value)) return { ok: false };
  const { lines } = value;
  if (!Array.isArray(lines) || lines.length > MAX_LINES) return { ok: false };
  const joined = new Map<number, StoredLine>();
  for (const raw of lines) {
    const line = parseLine(raw);
    if (!line) continue;
    const first = joined.get(line.id);
    if (first) {
      first.amount = Math.min(MAX_AMOUNT, first.amount + line.amount);
    } else {
      joined.set(line.id, line);
    }
  }
  return { ok: true, lines: [...joined.values()] };
}

/** The body of POST /basket/add: the basket, and one product id. */
export function parseAddBody(value: unknown): ParsedAdd {
  const basket = parseBasketBody(value);
  if (!basket.ok || !isRecord(value)) return { ok: false };
  const { productId } = value;
  if (!isWhole(productId, 1, Number.MAX_SAFE_INTEGER)) return { ok: false };
  return { ok: true, lines: basket.lines, productId };
}
