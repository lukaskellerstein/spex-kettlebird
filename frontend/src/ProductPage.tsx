import { useLoaded, type Product } from './api'
import { PriceAndStock, Waiting } from './parts'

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
      </div>
    </article>
  )
}
