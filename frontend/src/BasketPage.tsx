import { useState } from 'react'
import type { QuoteLine } from './api'
import { lineKey, setQuantity, useBasket } from './basket'
import { Waiting } from './parts'
import { lineName, QuoteLines, Totals, useQuote } from './quote'

function Controls({ line, quantity }: { line: QuoteLine; quantity: number }) {
  // What is typed, while it is not yet a quantity (empty or 0).
  const [draft, setDraft] = useState<string | null>(null)
  const name = line.name === null ? 'unavailable product' : lineName(line)

  function change(value: string) {
    if (/^\d+$/.test(value) && Number(value) >= 1) {
      setDraft(null)
      setQuantity(line, Math.min(Number(value), line.available))
    } else {
      setDraft(value)
    }
  }

  return (
    <span className="controls">
      {line.available > 0 && (
        <input
          type="number"
          min={1}
          max={line.available}
          aria-label={`Quantity of ${name}`}
          value={draft ?? quantity}
          onChange={(event) => change(event.target.value)}
          onBlur={() => setDraft(null)}
        />
      )}
      {line.available > 0 && quantity > line.available && (
        <button type="button" onClick={() => setQuantity(line, line.available)}>
          Change to {line.available}
        </button>
      )}
      <button
        type="button"
        aria-label={`Remove ${name}`}
        onClick={() => setQuantity(line, 0)}
      >
        Remove
      </button>
    </span>
  )
}

export function EmptyBasket() {
  return (
    <p>
      Your basket is empty. <a href="/">See our teas</a>.
    </p>
  )
}

export function BasketPage() {
  const basket = useBasket()
  const { quote, failed, fresh } = useQuote(basket)
  const quantities = new Map(basket.map((line) => [lineKey(line), line.quantity]))

  function content() {
    if (basket.length === 0) return <EmptyBasket />
    if (failed) return <Waiting state="failed" />
    if (!quote) return <Waiting state="loading" />
    // A line removed a moment ago may still be in the last quote.
    const lines = quote.lines.filter((line) => quantities.has(lineKey(line)))
    const blocked = lines.some((line) => line.problem)
    return (
      <>
        <QuoteLines
          lines={lines}
          controls={(line) => (
            <Controls line={line} quantity={quantities.get(lineKey(line))!} />
          )}
        />
        <Totals {...quote} />
        {blocked && <p>Change or remove the marked lines to order.</p>}
        {fresh && !blocked && <a href="/checkout">Go to checkout</a>}
      </>
    )
  }

  return (
    <>
      <h1>Your basket</h1>
      {content()}
    </>
  )
}
