import { useMemo, useSyncExternalStore } from 'react'

/** The basket is all the store keeps in the browser: which products, and how many, */
export const BASKET_KEY = 'kettlebird.basket'
/** and the secret link of the order made from it, to empty it once that order is paid. */
export const ORDERED_KEY = 'kettlebird.basket.ordered'

export interface BasketLine {
  product_id: number
  quantity: number
}

// The API's limits.
const MAX_LINES = 100
const MAX_QUANTITY = 1_000_000

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 1

/** Whatever is stored, only well-formed lines come out of it. */
function parse(stored: string): BasketLine[] {
  let data: unknown
  try {
    data = JSON.parse(stored)
  } catch {
    return []
  }
  if (!Array.isArray(data)) return []
  const lines = new Map<number, number>()
  for (const item of data as (Partial<BasketLine> | null)[]) {
    if (isCount(item?.product_id) && isCount(item.quantity)) {
      lines.set(item.product_id, Math.min(item.quantity, MAX_QUANTITY))
    }
  }
  return [...lines].slice(0, MAX_LINES).map(([product_id, quantity]) => ({ product_id, quantity }))
}

const stored = () => localStorage.getItem(BASKET_KEY) ?? '[]'
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener) // a change made in another tab
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

const changed = () => listeners.forEach((listener) => listener())

export const readBasket = () => parse(stored())

/** Adds the line or changes its quantity; 0 removes it. */
export function setQuantity(productId: number, quantity: number) {
  const lines = readBasket()
  const index = lines.findIndex((line) => line.product_id === productId)
  const line = { product_id: productId, quantity }
  if (index === -1) lines.push(line)
  else lines[index] = line
  localStorage.setItem(BASKET_KEY, JSON.stringify(lines.filter((l) => l.quantity > 0)))
  changed()
}

export const basketOrdered = (token: string) => localStorage.setItem(ORDERED_KEY, token)

/** Empties the basket, once, when the order made from it turns out to be paid. */
export function basketPaid(token: string) {
  if (localStorage.getItem(ORDERED_KEY) !== token) return
  localStorage.removeItem(ORDERED_KEY)
  localStorage.removeItem(BASKET_KEY)
  changed()
}

export function useBasket(): BasketLine[] {
  const value = useSyncExternalStore(subscribe, stored)
  return useMemo(() => parse(value), [value])
}
