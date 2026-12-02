import type { Kind, Loaded, Product } from './api'

export const KIND_NAMES: Record<Kind, string> = {
  green: 'Green tea',
  black: 'Black tea',
  oolong: 'Oolong',
  herbal: 'Herbal tea',
  teaware: 'Teaware',
}

export const czk = (amount: number) => `${amount.toLocaleString('en-US')} CZK`

export function PriceAndStock({ product }: { product: Product }) {
  return (
    <p className="price-and-stock">
      {product.price_czk !== null && (
        <strong>
          {czk(product.price_czk)}
          {product.size_g !== null && ` / ${product.size_g} g`}
        </strong>
      )}
      <span className={product.in_stock ? 'in-stock' : 'out-of-stock'}>
        {product.in_stock ? 'In stock' : 'Out of stock'}
      </span>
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
