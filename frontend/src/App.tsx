import { NotFound } from './parts'
import { ProductPage } from './ProductPage'
import { ShopPage } from './ShopPage'

function page(path: string) {
  if (path === '/') return <ShopPage />
  const product = /^\/products\/([1-9]\d{0,14})\/?$/.exec(path)
  if (product) return <ProductPage id={product[1]} />
  return <NotFound />
}

export function App({ path }: { path: string }) {
  return (
    <>
      <header>
        <a href="/">Kettlebird</a>
      </header>
      <main>{page(path)}</main>
    </>
  )
}
