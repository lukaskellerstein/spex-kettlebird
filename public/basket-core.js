// @ts-check
// The pure part of the basket script (research B6): no DOM, no fetch.
// Storage is passed in, so node:test can test it with a fake storage.
// Rules: specs/002-basket/contracts/browser-storage.md.

/** @typedef {{ id: number, amount: number, name: string }} Line */
/** @typedef {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} BasketStorage */

export const STORAGE_KEY = 'kettlebird.basket';
export const TEST_KEY = 'kettlebird.test';

// Copies of src/messages.ts (storeClosed, itemCount). A unit test keeps them equal.
export const CLOSED_TEXT = 'The store is closed for a moment. Please try again later.';

const MAX_LINES = 200;
const MAX_AMOUNT = 999;
const MAX_NAME = 200;

/**
 * @param {number} n
 * @returns {string}
 */
export function itemCountText(n) {
  return n === 1 ? '1 item' : `${n} items`;
}

/**
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @returns {value is number}
 */
function isWhole(value, min, max) {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * The read rules: drop a bad line, join two lines with one id (amounts added, up to 999).
 * @param {unknown} value
 * @returns {Line[]}
 */
export function cleanLines(value) {
  if (!Array.isArray(value)) return [];
  /** @type {Map<number, Line>} */
  const joined = new Map();
  for (const raw of value.slice(0, MAX_LINES)) {
    if (typeof raw !== 'object' || raw === null) continue;
    const { id, amount, name } = /** @type {Record<string, unknown>} */ (raw);
    if (!isWhole(id, 1, Number.MAX_SAFE_INTEGER) || !isWhole(amount, 1, MAX_AMOUNT)) continue;
    if (typeof name !== 'string' || name.length > MAX_NAME) continue;
    const first = joined.get(id);
    if (first) first.amount = Math.min(MAX_AMOUNT, first.amount + amount);
    else joined.set(id, { id, amount, name });
  }
  return [...joined.values()];
}

/**
 * True when the storage can write, read, and delete a test key.
 * @param {BasketStorage | null | undefined} storage
 * @returns {boolean}
 */
export function storageWorks(storage) {
  try {
    if (!storage) return false;
    storage.setItem(TEST_KEY, '1');
    const back = storage.getItem(TEST_KEY);
    storage.removeItem(TEST_KEY);
    return back === '1';
  } catch {
    return false;
  }
}

/**
 * The stored basket. Anything bad gives an empty basket, never an error.
 * @param {BasketStorage} storage
 * @returns {Line[]}
 */
export function readBasket(storage) {
  try {
    const text = storage.getItem(STORAGE_KEY);
    if (text === null) return [];
    const value = JSON.parse(text);
    if (typeof value !== 'object' || value === null || value.v !== 1) return [];
    return cleanLines(value.lines);
  } catch {
    return [];
  }
}

/**
 * Writes the whole basket. Throws if the storage throws.
 * @param {BasketStorage} storage
 * @param {Line[]} lines
 */
export function writeBasket(storage, lines) {
  const clean = lines.map(({ id, amount, name }) => ({ id, amount, name }));
  storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, lines: clean }));
}

/**
 * A typed amount: a whole number from 1 to 999, nothing else (FR-021).
 * @param {string} text
 * @returns {boolean}
 */
export function isValidAmountText(text) {
  return /^[1-9][0-9]{0,2}$/.test(text);
}

/**
 * @param {Line[]} lines
 * @param {number} id
 * @param {number} amount
 * @returns {Line[]}
 */
export function setAmount(lines, id, amount) {
  const safe = Math.min(MAX_AMOUNT, Math.max(1, Math.trunc(amount)));
  return lines.map((line) => (line.id === id ? { ...line, amount: safe } : line));
}

/**
 * @param {Line[]} lines
 * @param {number} id
 * @returns {Line[]}
 */
export function removeLine(lines, id) {
  return lines.filter((line) => line.id !== id);
}

/**
 * @param {Line[]} lines
 * @returns {number}
 */
export function countItems(lines) {
  return lines.reduce((sum, line) => sum + line.amount, 0);
}

/**
 * The basket for a link in memory mode: "b=12.2,1.1". No names.
 * @param {Line[]} lines
 * @returns {string}
 */
export function encodeHash(lines) {
  return `b=${lines.map((line) => `${line.id}.${line.amount}`).join(',')}`;
}

/**
 * Reads "#b=12.2,1.1" back. Bad parts are dropped. Names are empty.
 * @param {string} hash
 * @returns {Line[]}
 */
export function decodeHash(hash) {
  const text = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!text.startsWith('b=')) return [];
  const lines = text
    .slice(2)
    .split(',')
    .map((part) => {
      const bits = part.split('.');
      if (bits.length !== 2 || !bits.every((bit) => /^[0-9]{1,15}$/.test(bit))) return null;
      return { id: Number(bits[0]), amount: Number(bits[1]), name: '' };
    });
  return cleanLines(lines);
}
