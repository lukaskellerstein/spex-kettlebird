import type { Kind, Loaded, Product, Variant } from './api'

export const KIND_NAMES: Record<Kind, string> = {
  green: 'Green tea',
  black: 'Black tea',
  oolong: 'Oolong',
  herbal: 'Herbal tea',
  teaware: 'Teaware',
}

export const czk = (amount: number) => `${amount.toLocaleString('en-US')} CZK`

export const priceOfSize = ({ price_czk, size_g }: Pick<Variant, 'price_czk' | 'size_g'>) =>
  `${czk(price_czk)}${size_g === null ? '' : ` / ${size_g} g`}`

export function StockStatus({ inStock }: { inStock: boolean }) {
  return (
    <span className={inStock ? 'in-stock' : 'out-of-stock'}>
      {inStock ? 'In stock' : 'Out of stock'}
    </span>
  )
}

/** The summary of a product: its lowest price, "from" for a tea, and whether any size is there. */
export function PriceAndStock({ product }: { product: Product }) {
  const [cheapest] = [...product.variants].sort((a, b) => a.price_czk - b.price_czk)
  return (
    <p className="price-and-stock">
      {cheapest && (
        <strong>
          {cheapest.size_g !== null && 'from '}
          {priceOfSize(cheapest)}
        </strong>
      )}
      <StockStatus inStock={product.variants.some((v) => v.in_stock)} />
    </p>
  )
}

export function NotFound() {
  return (
    <>
      <h1>Page not found</h1>
      <p>
        We do not have this page. <a href="/">See our teas</a>.
      </p>
    </>
  )
}

export function Waiting({ state }: { state: Exclude<Loaded<unknown>['state'], 'ready'> }) {
  if (state === 'missing') return <NotFound />
  if (state === 'failed') {
    return <p role="alert">Something went wrong. Please reload the page.</p>
  }
  return <p>Loading…</p>
}
