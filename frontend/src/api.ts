import { useEffect, useState } from 'react'
import { goTo } from './navigate'

export type Kind = 'green' | 'black' | 'oolong' | 'herbal' | 'teaware'

export interface Variant {
  /** null for teaware, which has no sizes. */
  size_g: number | null
  price_czk: number
  in_stock: boolean
}

export interface Product {
  id: number
  name: string
  kind: Kind
  text: string
  photo_url: string
  /** The offered sizes, smallest first; teaware has its one variant. */
  variants: Variant[]
}

export interface Catalogue {
  groups: { kind: Kind; products: Product[] }[]
}

export type Loaded<T> =
  | { state: 'loading' }
  | { state: 'missing' }
  | { state: 'failed' }
  | { state: 'ready'; data: T }

async function load<T>(url: string): Promise<Loaded<T>> {
  try {
    const response = await fetch(url)
    // Only the back office answers 401: the owner is not, or no longer, signed in.
    if (response.status === 401) {
      goTo('/office/sign-in')
      return { state: 'loading' }
    }
    if (response.status === 404) return { state: 'missing' }
    if (!response.ok) return { state: 'failed' }
    return { state: 'ready', data: (await response.json()) as T }
  } catch {
    return { state: 'failed' }
  }
}

/** Loads once for each page: links are full page loads, so the url never changes. */
export function useLoaded<T>(url: string): Loaded<T> {
  const [result, setResult] = useState<Loaded<T>>({ state: 'loading' })
  useEffect(() => {
    let current = true
    void load<T>(url).then((loaded) => {
      if (current) setResult(loaded)
    })
    return () => {
      current = false
    }
  }, [url])
  return result
}

export type Problem = 'unavailable' | 'out_of_stock' | 'not_enough_stock'

export interface QuoteLine {
  product_id: number
  quantity: number
  name: string | null
  size_g: number | null
  photo_url: string | null
  unit_price_czk: number | null
  line_total_czk: number | null
  available: number
  problem: Problem | null
}

export interface Quote {
  lines: QuoteLine[]
  shipping_czk: number
  total_czk: number
}

export interface Order {
  number: number
  status: 'awaiting_payment' | 'paid' | 'payment_failed' | 'shipped'
  lines: { name: string; size_g: number | null; unit_price_czk: number; quantity: number }[]
  shipping_czk: number
  total_czk: number
  /** Where to pay, only while the order can still be paid. */
  payment_url: string | null
}

export interface PlacedOrder extends Order {
  token: string
}

export const postJson = (url: string, body: unknown) => sendJson('POST', url, body)

export function sendJson(method: 'POST' | 'PUT', url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
