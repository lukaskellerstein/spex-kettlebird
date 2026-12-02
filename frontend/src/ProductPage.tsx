import { useState } from 'react'
import { useLoaded, type Product, type Variant } from './api'
import { lineKey, readBasket, setQuantity } from './basket'
import { PriceAndStock, priceOfSize, StockStatus, Waiting } from './parts'
import { fetchQuote, problemText } from './quote'

function AddToBasket({ productId, size }: { productId: number; size: number | null }) {
  const [adding, setAdding] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function add() {
    setAdding(true)
    const wanted = { product_id: productId, size_g: size }
    const inBasket = readBasket().find((line) => lineKey(line) === lineKey(wanted))?.quantity ?? 0
    const quantity = inBasket + 1
    try {
      // The server says whether there is stock for one more.
      const [line] = (await fetchQuote([{ ...wanted, quantity }])).lines
      if (!line.problem) setQuantity(wanted, quantity)
      setMessage(problemText(line) ?? 'Added to your basket.')
    } catch {
      setMessage('Something went wrong. Please try again.')
    }
    setAdding(false)
  }

  return (
    <>
      <button type="button" disabled={adding} onClick={() => void add()}>
        Add to basket
      </button>
      <p role="status">{message}</p>
    </>
  )
}

/** The offered sizes of a tea. The first one in stock is chosen until the customer picks. */
function Sizes({ productId, variants }: { productId: number; variants: Variant[] }) {
  const [picked, setPicked] = useState<number | null>(null)
  const chosen =
    variants.find((v) => v.size_g === picked) ?? variants.find((v) => v.in_stock) ?? null

  return (
    <>
      <fieldset className="sizes">
        <legend>Size</legend>
        {variants.map((variant) => (
          <label key={variant.size_g}>
            <input
              type="radio"
              name="size"
              checked={variant === chosen}
              disabled={!variant.in_stock}
              onChange={() => setPicked(variant.size_g)}
            />
            <strong>{priceOfSize(variant)}</strong>
            <StockStatus inStock={variant.in_stock} />
          </label>
        ))}
      </fieldset>
      {chosen?.in_stock && (
        <AddToBasket key={chosen.size_g} productId={productId} size={chosen.size_g} />
      )}
    </>
  )
}

function Offer({ product }: { product: Product }) {
  // Teaware has no sizes; a tea with none on offer reads the same: out of stock.
  if (product.variants.some((v) => v.size_g !== null)) {
    return <Sizes productId={product.id} variants={product.variants} />
  }
  return (
    <>
      <PriceAndStock product={product} />
      {product.variants.some((v) => v.in_stock) && (
        <AddToBasket productId={product.id} size={null} />
      )}
    </>
  )
}

export function ProductPage({ id }: { id: string }) {
  const product = useLoaded<Product>(`/api/products/${id}`)
  if (product.state !== 'ready') return <Waiting state={product.state} />

  return (
    <article className="product">
      <img src={product.data.photo_url} alt={product.data.name} />
      <div>
        <h1>{product.data.name}</h1>
        <p>{product.data.text}</p>
        <Offer product={product.data} />
      </div>
    </article>
  )
}
