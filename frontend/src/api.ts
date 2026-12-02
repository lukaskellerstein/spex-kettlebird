import { useEffect, useState } from 'react'

export type Kind = 'green' | 'black' | 'oolong' | 'herbal' | 'teaware'

export interface Product {
  id: number
  name: string
  kind: Kind
  text: string
  photo_url: string
  size_g: number | null
  price_czk: number | null
  in_stock: boolean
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
