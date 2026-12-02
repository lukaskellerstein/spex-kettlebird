import { BasketPage } from './BasketPage'
import { useBasket } from './basket'
import { CheckoutPage } from './CheckoutPage'
import { PrivacyPage, TermsPage, WithdrawalPage } from './LegalPages'
import { NewOrdersPage, OfficeOrderPage } from './OfficeOrders'
import { EditProductPage, NewProductPage, OfficeProductsPage } from './OfficeProducts'
import { SetupPage, SignInPage } from './OfficeSignIn'
import { OrderPage } from './OrderPage'
import { NotFound } from './parts'
import { ProductPage } from './ProductPage'
import { ShopPage } from './ShopPage'

const PAGES: Record<string, () => React.JSX.Element> = {
  '/': ShopPage,
  '/basket': BasketPage,
  '/checkout': CheckoutPage,
  '/office': NewOrdersPage,
  '/office/products': OfficeProductsPage,
  '/office/products/new': NewProductPage,
  '/office/sign-in': SignInPage,
  '/office/setup': SetupPage,
  '/privacy': PrivacyPage,
  '/terms': TermsPage,
  '/withdrawal': WithdrawalPage,
}

function page(path: string) {
  const exact = path.replace(/(?<=.)\/$/, '')
  if (Object.hasOwn(PAGES, exact)) {
    const Page = PAGES[exact]
    return <Page />
  }
  const product = /^\/products\/([1-9]\d{0,14})\/?$/.exec(path)
  if (product) return <ProductPage id={product[1]} />
  const order = /^\/orders\/([\w-]{1,100})\/?$/.exec(path)
  if (order) return <OrderPage token={order[1]} />
  const officeOrder = /^\/office\/orders\/([1-9]\d{0,14})\/?$/.exec(path)
  if (officeOrder) return <OfficeOrderPage number={officeOrder[1]} />
  const officeProduct = /^\/office\/products\/([1-9]\d{0,14})\/?$/.exec(path)
  if (officeProduct) return <EditProductPage id={officeProduct[1]} />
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
