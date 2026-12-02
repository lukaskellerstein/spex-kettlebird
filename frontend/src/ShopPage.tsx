import { useLoaded, type Catalogue } from './api'
import { KIND_NAMES, PriceAndStock, Waiting } from './parts'

export function ShopPage() {
  const catalogue = useLoaded<Catalogue>('/api/products')
  if (catalogue.state !== 'ready') return <Waiting state={catalogue.state} />

  return (
    <>
      <h1>Our teas and teaware</h1>
      {catalogue.data.groups.map((group) => (
        <section key={group.kind} aria-labelledby={`kind-${group.kind}`}>
          <h2 id={`kind-${group.kind}`}>{KIND_NAMES[group.kind]}</h2>
          <ul className="products">
            {group.products.map((product) => (
              <li key={product.id}>
                <a href={`/products/${product.id}`}>
                  <img src={product.photo_url} alt={product.name} />
                  <h3>{product.name}</h3>
                </a>
                <p>{product.text}</p>
                <PriceAndStock product={product} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
