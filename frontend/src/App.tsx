import { BasketPage } from './BasketPage'
import { useBasket } from './basket'
import { CheckoutPage } from './CheckoutPage'
import { PrivacyPage, TermsPage, WithdrawalPage } from './LegalPages'
import { OrderPage } from './OrderPage'
import { NotFound } from './parts'
import { ProductPage } from './ProductPage'
import { ShopPage } from './ShopPage'

const PAGES: Record<string, () => React.JSX.Element> = {
  '/': ShopPage,
  '/basket': BasketPage,
  '/checkout': CheckoutPage,
  '/privacy': PrivacyPage,
  '/terms': TermsPage,
  '/withdrawal': WithdrawalPage,
}

function page(path: string) {
  if (Object.hasOwn(PAGES, path)) {
    const Page = PAGES[path]
    return <Page />
  }
  const product = /^\/products\/([1-9]\d{0,14})\/?$/.exec(path)
  if (product) return <ProductPage id={product[1]} />
  const order = /^\/orders\/([\w-]{1,100})\/?$/.exec(path)
  if (order) return <OrderPage token={order[1]} />
  return <NotFound />
}

function BasketLink() {
  const count = useBasket().reduce((sum, line) => sum + line.quantity, 0)
  return <a href="/basket">{count ? `Basket (${count})` : 'Basket'}</a>
}

export function App({ path }: { path: string }) {
  return (
    <>
      <header>
        <a href="/" className="brand">
          Kettlebird
        </a>
        <BasketLink />
      </header>
      <main>{page(path)}</main>
      <footer>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms and conditions</a>
        <a href="/withdrawal">Withdrawal</a>
      </footer>
    </>
  )
}
