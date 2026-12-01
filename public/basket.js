// @ts-check
// The page part of the basket (research B6, contracts/basket-ui.md,
// contracts/browser-storage.md). A module script runs after the HTML is read.
// It never builds HTML from stored data: it sets text with textContent only.
import {
  CLOSED_TEXT,
  cleanLines,
  countItems,
  decodeHash,
  encodeHash,
  isValidAmountText,
  itemCountText,
  readBasket,
  removeLine,
  STORAGE_KEY,
  setAmount,
  storageWorks,
  writeBasket,
} from './basket-core.js';

/** @typedef {import('./basket-core.js').Line} Line */

/** @type {Storage | null} */
let storage = null;
try {
  storage = storageWorks(window.localStorage) ? window.localStorage : null;
} catch {
  storage = null;
}

/** Memory mode (FR-029): the basket lives only while the page is open. */
let memory = storage === null;

/** @type {Line[]} */
let lines = memory ? decodeHash(location.hash) : readBasket(/** @type {Storage} */ (storage));

/**
 * Keeps the basket, in storage or in memory. A write that throws switches to memory mode.
 * @param {Line[]} next
 */
function keep(next) {
  lines = next;
  if (!memory && storage) {
    try {
      writeBasket(storage, lines);
    } catch {
      memory = true;
    }
  }
  showCount();
  updateLinks();
}

/** Writes the item count into every basket link. */
function showCount() {
  const text = itemCountText(countItems(lines));
  for (const el of document.querySelectorAll('.basket-count')) el.textContent = text;
}

/**
 * Calls a basket route. Gives the parsed answer, or null on a network error
 * or a status that is not 200.
 * @param {string} path
 * @param {unknown} body
 * @returns {Promise<any>}
 */
async function post(path, body) {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status !== 200) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Store page: "Add to basket" (contracts/basket-ui.md → Store page).

/**
 * @param {HTMLButtonElement} button
 */
async function addProduct(button) {
  const productId = Number(button.dataset.productId);
  const note = button.parentElement?.querySelector('.basket-note');
  // Busy: a double tap adds 1 at a time. The page does not move or reload.
  button.disabled = true;
  const answer = await post('/basket/add', { lines, productId });
  if (answer && Array.isArray(answer.lines)) {
    keep(cleanLines(answer.lines));
    if (note) note.textContent = String(answer.note ?? '');
    if (answer.result === 'out-of-stock' || answer.result === 'unknown') button.hidden = true;
  } else if (note) {
    note.textContent = CLOSED_TEXT;
  }
  button.disabled = false;
}

for (const button of document.querySelectorAll('button.add-to-basket')) {
  if (!(button instanceof HTMLButtonElement)) continue;
  button.hidden = false;
  button.addEventListener('click', () => {
    if (!button.disabled) void addProduct(button);
  });
}

// ---------------------------------------------------------------------------
// Basket page (contracts/basket-ui.md → Basket page, Basket area).

const area = document.getElementById('basket-area');

/** Each refresh gets a number. An answer to an older refresh is dropped. */
let refreshNumber = 0;

/**
 * Asks the server for the checked basket, and shows it in #basket-area.
 * @returns {Promise<boolean>} true when the area shows the answer
 */
async function refreshArea() {
  if (!area) return false;
  const mine = ++refreshNumber;
  const answer = await post('/basket/view', { lines });
  if (mine !== refreshNumber) return false;
  if (answer && Array.isArray(answer.lines) && typeof answer.html === 'string') {
    keep(cleanLines(answer.lines));
    // The one place with HTML: the server made it with `html` from hono/html,
    // which escapes every product value (research B3).
    area.innerHTML = answer.html;
    return true;
  }
  // The stored basket does not change. The area says the store is closed.
  const closed = document.createElement('p');
  closed.className = 'closed';
  closed.textContent = CLOSED_TEXT;
  area.replaceChildren(closed);
  return false;
}

/** In memory mode, the links carry the basket after # (browser-storage.md → Memory mode). */
function updateLinks() {
  if (!memory) return;
  const hash = `#${encodeHash(lines)}`;
  for (const link of document.querySelectorAll('a.basket-link')) {
    if (link instanceof HTMLAnchorElement) link.href = `/basket${hash}`;
  }
  for (const link of document.querySelectorAll('a.back-to-store')) {
    if (link instanceof HTMLAnchorElement) link.href = `/${hash}`;
  }
}

// ---------------------------------------------------------------------------
// Basket page: +, −, typed amount, Remove (contracts/basket-ui.md → Script behavior).
// The area is replaced after each answer, so one listener on the area serves
// every line.

/** The controls that keep the focus after an answer, by class. */
const CONTROLS = ['amount-up', 'amount-down', 'amount-input', 'remove'];

/**
 * Stores a change at once, asks the server, then puts the focus back on the
 * same control of the same line. If that line is gone, on the <h2>.
 * @param {Line[]} next
 * @param {number} id
 * @param {string} control
 */
async function change(next, id, control) {
  keep(next);
  if (!(await refreshArea()) || !area) return;
  const line = area.querySelector(`li.basket-line[data-product-id="${id}"]`);
  const target = line?.querySelector(`.${control}`) ?? null;
  if (target instanceof HTMLButtonElement && target.disabled) {
    // A turned-off − cannot take the focus. The amount field of the line can.
    focusOn(line?.querySelector('.amount-input') ?? null);
  } else if (target) {
    focusOn(target);
  } else {
    const heading = document.querySelector('main h2');
    if (heading instanceof HTMLElement) heading.tabIndex = -1;
    focusOn(heading);
  }
}

/** @param {Element | null} el */
function focusOn(el) {
  if (el instanceof HTMLElement) el.focus();
}

/**
 * The line and product id of a control in the area.
 * @param {EventTarget | null} target
 */
function lineOf(target) {
  if (!(target instanceof Element)) return null;
  const line = target.closest('li.basket-line');
  if (!(line instanceof HTMLElement)) return null;
  const id = Number(line.dataset.productId);
  const stored = lines.find((l) => l.id === id);
  return stored ? { id, amount: stored.amount } : null;
}

if (area) {
  area.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    const found = lineOf(button);
    if (!button || !found) return;
    const control = CONTROLS.find((name) => button.classList.contains(name)) ?? '';
    if (control === 'amount-up') {
      void change(setAmount(lines, found.id, found.amount + 1), found.id, control);
    } else if (control === 'amount-down' && found.amount >= 2) {
      void change(setAmount(lines, found.id, found.amount - 1), found.id, control);
    } else if (control === 'remove') {
      void change(removeLine(lines, found.id), found.id, control);
    }
  });

  area.addEventListener('change', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.classList.contains('amount-input')) return;
    const found = lineOf(input);
    if (!found) return;
    if (isValidAmountText(input.value)) {
      void change(setAmount(lines, found.id, Number(input.value)), found.id, 'amount-input');
    } else {
      // Not a whole number from 1 to 999: the old value comes back, no call (FR-021).
      input.value = String(found.amount);
    }
  });
}

// ---------------------------------------------------------------------------
// Tabs (browser-storage.md → Tabs): another tab changed the basket. Last write wins.

window.addEventListener('storage', (event) => {
  if (memory || !storage || event.key !== STORAGE_KEY) return;
  lines = readBasket(storage);
  showCount();
  void refreshArea();
});

showCount();
updateLinks();
void refreshArea();
