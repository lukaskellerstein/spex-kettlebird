import { useState } from 'react'
import { useLoaded, type Product } from './api'
import { readBasket, setQuantity } from './basket'
import { PriceAndStock, Waiting } from './parts'
import { fetchQuote, problemText } from './quote'

function AddToBasket({ productId }: { productId: number }) {
  const [adding, setAdding] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function add() {
    setAdding(true)
    const inBasket = readBasket().find((line) => line.product_id === productId)?.quantity ?? 0
    const quantity = inBasket + 1
    try {
      // The server says whether there is stock for one more.
      const [line] = (await fetchQuote([{ product_id: productId, quantity }])).lines
      if (!line.problem) setQuantity(productId, quantity)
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

export function ProductPage({ id }: { id: string }) {
  const product = useLoaded<Product>(`/api/products/${id}`)
  if (product.state !== 'ready') return <Waiting state={product.state} />

  return (
    <article className="product">
      <img src={product.data.photo_url} alt={product.data.name} />
      <div>
        <h1>{product.data.name}</h1>
        <p>{product.data.text}</p>
        <PriceAndStock product={product.data} />
        {product.data.in_stock && <AddToBasket productId={product.data.id} />}
      </div>
    </article>
  )
}
