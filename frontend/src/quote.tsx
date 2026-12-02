import { useEffect, useState, type ReactNode } from 'react'
import { postJson, type Quote, type QuoteLine } from './api'
import { lineKey, type BasketLine } from './basket'
import { czk } from './parts'

export async function fetchQuote(lines: BasketLine[]): Promise<Quote> {
  const response = await postJson('/api/basket', { lines })
  if (!response.ok) throw new Error(`The basket was not priced: ${response.status}`)
  return (await response.json()) as Quote
}

/**
 * The server's price of the basket. While a newer one is on its way, the last one stays
 * with `fresh` false. `refresh` asks again for the same basket.
 */
export function useQuote(lines: BasketLine[]) {
  const [asked, setAsked] = useState(0)
  const key = JSON.stringify([asked, lines])
  const [result, setResult] = useState<{ key: string; quote: Quote | null }>()
  useEffect(() => {
    let current = true
    const [, wanted] = JSON.parse(key) as [number, BasketLine[]]
    fetchQuote(wanted).then(
      (quote) => current && setResult({ key, quote }),
      () => current && setResult({ key, quote: null }),
    )
    return () => {
      current = false
    }
  }, [key])
  return {
    quote: result?.quote ?? null,
    failed: result?.key === key && result.quote === null,
    fresh: result?.key === key && result.quote !== null,
    refresh: () => setAsked((n) => n + 1),
  }
}

export function problemText(line: Pick<QuoteLine, 'problem' | 'available' | 'name' | 'size_g'>) {
  if (line.problem === 'unavailable') {
    // A name with it: the product is still in the shop, only this size is not.
    const what = line.name !== null && line.size_g !== null ? 'size' : 'product'
    return `This ${what} is no longer sold.`
  }
  if (line.problem === 'out_of_stock') return 'Out of stock.'
  if (line.problem === 'not_enough_stock') return `Only ${line.available} in stock.`
  return null
}

export const lineName = (line: { name: string | null; size_g: number | null }) =>
  `${line.name ?? 'Unavailable product'}${line.size_g === null ? '' : `, ${line.size_g} g`}`

export function Totals({ shipping_czk, total_czk }: { shipping_czk: number; total_czk: number }) {
  return (
    <dl className="totals">
      <dt>Shipping</dt>
      <dd data-testid="shipping">{czk(shipping_czk)}</dd>
      <dt>Total</dt>
      <dd data-testid="total">
        <strong>{czk(total_czk)}</strong>
      </dd>
    </dl>
  )
}

/** The lines of the basket with their prices; `controls` are what a line can be changed with. */
export function QuoteLines({
  lines,
  controls,
}: {
  lines: QuoteLine[]
  controls?: (line: QuoteLine) => ReactNode
}) {
  return (
    <ul className="lines">
      {lines.map((line) => (
        <li key={lineKey(line)}>
          <span>
            <span>{line.name ?? 'Unavailable product'}</span>
            {line.size_g !== null && <span> {line.size_g} g</span>}
          </span>
          {line.unit_price_czk !== null && <span>{czk(line.unit_price_czk)} each</span>}
          {controls ? controls(line) : <span>Quantity: {line.quantity}</span>}
          {line.line_total_czk !== null && !line.problem && (
            <strong>{czk(line.line_total_czk)}</strong>
          )}
          {line.problem && <span className="out-of-stock">{problemText(line)}</span>}
        </li>
      ))}
    </ul>
  )
}
