import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import html from '../index.html?raw'
import manifest from '../package.json?raw'
import type { Order, Product, Quote, QuoteLine } from './api'
import { App } from './App'
import { BASKET_KEY, ORDERED_KEY, type BasketLine } from './basket'
import { goTo } from './navigate'

vi.mock('./navigate', () => ({ goTo: vi.fn() }))

const sencha: Product = {
  id: 3,
  name: 'Sencha',
  kind: 'green',
  text: 'A grassy green tea.',
  photo_url: '/photos/sencha.svg',
  variants: [{ size_g: 100, price_czk: 170, in_stock: true }],
}

/** A stand-in for the API: it prices whatever basket it is sent, as the server does. */
interface Store {
  stock: Record<number, number>
  price: Record<number, number>
  orders: unknown[]
  /** What the saved order looks like when its link is opened. */
  saved: Partial<Order>
  answerOrder: () => { status: number; body: unknown }
}

let store: Store

const placed = {
  token: 'secret-token',
  number: 1001,
  status: 'awaiting_payment',
  lines: [{ name: 'Sencha', size_g: 100, unit_price_czk: 170, quantity: 2 }],
  shipping_czk: 99,
  total_czk: 439,
  payment_url: '/fake-pay/abc',
}

function quote(lines: BasketLine[]): Quote {
  const quoted: QuoteLine[] = lines.map(({ product_id, size_g, quantity }) => {
    const available = store.stock[product_id] ?? 0
    const known = product_id in store.stock
    const price = known ? store.price[product_id] : null
    return {
      product_id,
      quantity,
      available,
      name: known ? `Tea ${product_id}` : null,
      size_g,
      photo_url: known ? '/photos/p.svg' : null,
      unit_price_czk: price,
      line_total_czk: price === null ? null : price * quantity,
      problem: !known
        ? 'unavailable'
        : available === 0
          ? 'out_of_stock'
          : quantity > available
            ? 'not_enough_stock'
            : null,
    }
  })
  const goods = quoted.reduce((sum, l) => sum + (l.problem ? 0 : l.line_total_czk!), 0)
  const shipping = goods ? 99 : 0
  return { lines: quoted, shipping_czk: shipping, total_czk: goods + shipping }
}

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  store = {
    stock: { 3: 2, 4: 5 },
    price: { 3: 170, 4: 900 },
    orders: [],
    saved: {},
    answerOrder: () => ({ status: 201, body: placed }),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const reply = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), { status })
      if (url === '/api/basket') return reply(200, quote(JSON.parse(String(init!.body)).lines))
      if (url === '/api/orders') {
        store.orders.push(JSON.parse(String(init!.body)))
        const { status, body } = store.answerOrder()
        return reply(status, body)
      }
      if (url === '/api/orders/secret-token') return reply(200, { ...placed, ...store.saved })
      if (url === '/api/products/3') return reply(200, sencha)
      if (url === '/api/products/5') return reply(200, {
          ...sencha,
          id: 5,
          variants: [{ size_g: 100, price_czk: 170, in_stock: false }],
        })
      if (url === '/api/products/6') {
        return reply(200, {
          ...sencha,
          id: 3,
          variants: [
            { size_g: 50, price_czk: 95, in_stock: true },
            { size_g: 250, price_czk: 390, in_stock: true },
          ],
        })
      }
      if (url === '/api/products') return reply(200, { groups: [] })
      return reply(404, {})
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.mocked(goTo).mockClear()
})

const fill = (lines: BasketLine[]) => localStorage.setItem(BASKET_KEY, JSON.stringify(lines))
const saved = () => JSON.parse(localStorage.getItem(BASKET_KEY) ?? '[]') as BasketLine[]
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

async function addButton() {
  return screen.findByRole('button', { name: 'Add to basket' })
}

test('a product in stock can be added, up to its stock and no further', async () => {
  render(<App path="/products/3" />)
  const add = await addButton()

  fireEvent.click(add)
  await screen.findByText('Added to your basket.')
  expect(saved()).toEqual([{ product_id: 3, size_g: 100, quantity: 1 }])
  fireEvent.click(add)
  await waitFor(() => expect(saved()).toEqual([{ product_id: 3, size_g: 100, quantity: 2 }]))
  expect(screen.getByRole('link', { name: 'Basket (2)' })).toBeTruthy()

  fireEvent.click(add)
  await screen.findByText('Only 2 in stock.')
  expect(saved()).toEqual([{ product_id: 3, size_g: 100, quantity: 2 }])
})

test('an out-of-stock product has no button to add it', async () => {
  render(<App path="/products/5" />)

  expect(await screen.findByText('Out of stock')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Add to basket' })).toBeNull()
})

test('the quantity can be changed, never above the stock, and the line removed', async () => {
  fill([{ product_id: 3, size_g: 100, quantity: 1 }])
  render(<App path="/basket" />)
  const quantity = await screen.findByLabelText('Quantity of Tea 3, 100 g')

  fireEvent.change(quantity, { target: { value: '2' } })
  expect(saved()).toEqual([{ product_id: 3, size_g: 100, quantity: 2 }])
  fireEvent.change(quantity, { target: { value: '50' } })
  expect(saved()).toEqual([{ product_id: 3, size_g: 100, quantity: 2 }])
  fireEvent.change(quantity, { target: { value: '0' } })
  fireEvent.change(quantity, { target: { value: '' } })
  expect(saved()).toEqual([{ product_id: 3, size_g: 100, quantity: 2 }])

  fireEvent.click(screen.getByRole('button', { name: 'Remove Tea 3, 100 g' }))
  expect(saved()).toEqual([])
  expect(await screen.findByText(/Your basket is empty/)).toBeTruthy()
})

test('the basket survives a page reload', async () => {
  render(<App path="/products/3" />)
  fireEvent.click(await addButton())
  await screen.findByText('Added to your basket.')

  cleanup()
  render(<App path="/basket" />)

  expect(await screen.findByText('Tea 3')).toBeTruthy()
  expect((screen.getByLabelText('Quantity of Tea 3, 100 g') as HTMLInputElement).value).toBe('1')
})

test.each(['not json', '{"a":1}', '[{"product_id":"3","quantity":-1}, null]'])(
  'a damaged stored basket (%s) reads as empty',
  async (stored) => {
    localStorage.setItem(BASKET_KEY, stored)
    render(<App path="/basket" />)

    expect(await screen.findByText(/Your basket is empty/)).toBeTruthy()
  },
)

test.each(['/basket', '/checkout'])(
  '%s shows each line, the shipping charge and the total from the server',
  async (path) => {
    fill([
      { product_id: 3, size_g: 100, quantity: 2 },
      { product_id: 4, size_g: null, quantity: 1 },
    ])
    render(<App path={path} />)

    expect(await screen.findByText('Tea 3')).toBeTruthy()
    expect(screen.getByText('Tea 4')).toBeTruthy()
    expect(screen.getByText('340 CZK')).toBeTruthy()
    expect(screen.getByTestId('shipping').textContent).toBe('99 CZK')
    expect(screen.getByTestId('total').textContent).toBe('1,339 CZK')
  },
)

test('lines that are hidden or short of stock are reported and stop the checkout', async () => {
  fill([
    { product_id: 3, size_g: 100, quantity: 4 },
    { product_id: 9, size_g: 100, quantity: 1 },
  ])
  render(<App path="/basket" />)

  expect(await screen.findByText('Only 2 in stock.')).toBeTruthy()
  expect(screen.getByText('This product is no longer sold.')).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Go to checkout' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Change to 2' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remove unavailable product' }))
  expect(await screen.findByRole('link', { name: 'Go to checkout' })).toBeTruthy()
  expect(saved()).toEqual([{ product_id: 3, size_g: 100, quantity: 2 }])
})

async function checkout() {
  fill([{ product_id: 3, size_g: 100, quantity: 2 }])
  render(<App path="/checkout" />)
  await screen.findByText('Tea 3')
}

function fillForm(postcode = '602 00') {
  type('Name', 'Jana Nováková')
  type('Street and number', 'Dlouhá 12')
  type('City', 'Brno')
  type(/Postcode/, postcode)
  type('Email', 'jana@example.com')
}

const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Place order' }))
const acceptTerms = () => fireEvent.click(screen.getByRole('checkbox', { name: /I accept/ }))

test('the checkout asks for name, address and email only: no account, no country', async () => {
  await checkout()

  const fields = screen.getAllByRole('textbox').map((f) => f.getAttribute('name'))
  expect(fields).toEqual(['name', 'street', 'city', 'postcode', 'email'])
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.queryByLabelText(/country|password/i)).toBeNull()
})

test('missing and invalid details are marked and nothing is sent', async () => {
  await checkout()
  acceptTerms()
  submit()
  for (const message of [
    'Enter your name.',
    'Enter your street and number.',
    'Enter your city.',
    'Enter a 5-digit Czech postcode.',
    'Enter a valid email address.',
  ]) {
    expect(screen.getByText(message)).toBeTruthy()
  }

  fillForm('6020')
  type('Email', 'jana@example')
  submit()
  expect(screen.queryByText('Enter your name.')).toBeNull()
  expect(screen.getByText('Enter a 5-digit Czech postcode.')).toBeTruthy()
  expect(screen.getByText('Enter a valid email address.')).toBeTruthy()
  expect(store.orders).toEqual([])
})

test('an order cannot be placed without ticking the terms', async () => {
  await checkout()
  fillForm()
  submit()

  expect(screen.getByText('Accept the terms to place the order.')).toBeTruthy()
  expect(store.orders).toEqual([])
})

test.each(['602 00', '60200'])(
  'the order is placed with the postcode %s and the basket is kept until paid',
  async (postcode) => {
    await checkout()
    fillForm(postcode)
    acceptTerms()
    submit()

    expect(await screen.findByRole('heading', { name: 'Order 1001' })).toBeTruthy()
    expect(screen.getByText(/awaiting payment/)).toBeTruthy()
    expect(window.location.pathname).toBe('/orders/secret-token')
    expect(goTo).toHaveBeenCalledExactlyOnceWith('/fake-pay/abc')
    expect(screen.getByRole('link', { name: 'Pay now' }).getAttribute('href')).toBe('/fake-pay/abc')
    expect(store.orders).toEqual([
      {
        name: 'Jana Nováková',
        street: 'Dlouhá 12',
        city: 'Brno',
        postcode,
        email: 'jana@example.com',
        accept_terms: true,
        lines: [{ product_id: 3, size_g: 100, quantity: 2 }],
        expected_total_czk: 439,
      },
    ])
    expect(saved()).toEqual([{ product_id: 3, size_g: 100, quantity: 2 }])
  },
)

test('an order refused for stock says so and shows the basket as it is now', async () => {
  await checkout()
  fillForm()
  acceptTerms()
  store.answerOrder = () => {
    store.stock[3] = 1
    return { status: 409, body: { detail: { reason: 'stock' } } }
  }
  submit()

  expect((await screen.findByRole('alert')).textContent).toContain('not placed')
  expect(await screen.findByText('Only 1 in stock.')).toBeTruthy()
  expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Jana Nováková')
})

test('a field the server refuses is marked', async () => {
  await checkout()
  fillForm()
  acceptTerms()
  store.answerOrder = () => ({ status: 422, body: { detail: [{ loc: ['body', 'email'] }] } })
  submit()

  expect(await screen.findByText('Enter a valid email address.')).toBeTruthy()
})

test('the saved order can be opened again by its link', async () => {
  render(<App path="/orders/secret-token" />)

  expect(await screen.findByRole('heading', { name: 'Order 1001' })).toBeTruthy()
  expect(screen.getByTestId('total').textContent).toBe('439 CZK')
})

test('a paid order shows its number and empties the basket it came from, once', async () => {
  await checkout()
  fillForm()
  acceptTerms()
  submit()
  await screen.findByRole('heading', { name: 'Order 1001' })
  cleanup()

  store.saved = { status: 'paid', payment_url: null }
  render(<App path="/orders/secret-token" />)

  expect(await screen.findByRole('heading', { name: 'Order 1001' })).toBeTruthy()
  expect(screen.getByText(/Your order is paid/)).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Pay now' })).toBeNull()
  await waitFor(() => expect(saved()).toEqual([]))
  expect(screen.getByRole('link', { name: 'Basket' })).toBeTruthy()

  // A later basket is not emptied by opening the old order again.
  cleanup()
  fill([{ product_id: 4, size_g: null, quantity: 1 }])
  render(<App path="/orders/secret-token" />)
  await screen.findByRole('heading', { name: 'Order 1001' })
  expect(saved()).toEqual([{ product_id: 4, size_g: null, quantity: 1 }])
})

test('a failed or cancelled payment is said and the basket is kept', async () => {
  fill([{ product_id: 3, size_g: 100, quantity: 2 }])
  localStorage.setItem(ORDERED_KEY, 'secret-token')
  store.saved = { status: 'payment_failed', payment_url: null }
  render(<App path="/orders/secret-token" />)

  expect(await screen.findByText(/payment did not happen/)).toBeTruthy()
  expect(screen.getByText(/no longer reserved/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Go to your basket' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Pay now' })).toBeNull()
  expect(saved()).toEqual([{ product_id: 3, size_g: 100, quantity: 2 }])
})

test.each([
  '/',
  '/products/3',
  '/basket',
  '/checkout',
  '/orders/secret-token',
  '/privacy',
  '/terms',
  '/withdrawal',
  '/nothing',
])('%s links to the privacy, terms and withdrawal pages', async (path) => {
  render(<App path={path} />)

  const footer = within(screen.getByRole('contentinfo'))
  expect(footer.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
    '/privacy',
    '/terms',
    '/withdrawal',
  ])
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
})

test.each([
  ['/privacy', 'Privacy', /110\/2019/],
  ['/terms', 'Terms and conditions', /89\/2012/],
  ['/withdrawal', 'Withdrawal from the contract', /within 14 days/],
])('%s is marked as a draft and speaks of Czech law', (path, title, law) => {
  render(<App path={path} />)

  expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy()
  expect(screen.getByRole('note').textContent).toMatch(/Draft/)
  expect(screen.getByRole('main').textContent).toMatch(law)
})

test('only the basket is stored: no cookie, no session storage, no customer details', async () => {
  const cookies = vi.spyOn(document, 'cookie', 'set')
  await checkout()
  fillForm()
  acceptTerms()
  submit()
  await screen.findByRole('heading', { name: 'Order 1001' })

  expect(cookies).not.toHaveBeenCalled()
  expect(sessionStorage.length).toBe(0)
  expect(Object.keys(localStorage).sort()).toEqual([BASKET_KEY, ORDERED_KEY])
  expect(localStorage.getItem(ORDERED_KEY)).toBe('secret-token')
  expect(saved().map((l) => Object.keys(l))).toEqual([['product_id', 'size_g', 'quantity']])
})

test('the page loads no script, style or picture from another site', () => {
  expect(html).not.toMatch(/(src|href)=["'](https?:)?\/\//)
  const { dependencies } = JSON.parse(manifest)
  expect(Object.keys(dependencies)).toEqual(['react', 'react-dom'])
})

test('two sizes of one tea are two lines, each changed and removed on its own', async () => {
  fill([
    { product_id: 3, size_g: 50, quantity: 1 },
    { product_id: 3, size_g: 250, quantity: 1 },
  ])
  render(<App path="/basket" />)
  const small = await screen.findByLabelText('Quantity of Tea 3, 50 g')
  expect(screen.getByText('50 g')).toBeTruthy()
  expect(screen.getByText('250 g')).toBeTruthy()

  fireEvent.change(small, { target: { value: '2' } })
  expect(saved().map((l) => [l.size_g, l.quantity])).toEqual([
    [50, 2],
    [250, 1],
  ])
  fireEvent.click(await screen.findByRole('button', { name: 'Remove Tea 3, 250 g' }))
  expect(saved()).toEqual([{ product_id: 3, size_g: 50, quantity: 2 }])
})

test('teaware in the basket shows no size', async () => {
  fill([{ product_id: 4, size_g: null, quantity: 1 }])
  render(<App path="/basket" />)

  expect(await screen.findByLabelText('Quantity of Tea 4')).toBeTruthy()
  expect(screen.getByRole('main').textContent).not.toMatch(/\d g\b|size/i)
})

test('the size picked on the product page is the one added to the basket', async () => {
  render(<App path="/products/6" />)

  fireEvent.click(await addButton())
  await screen.findByText('Added to your basket.')
  fireEvent.click(screen.getByRole('radio', { name: /250 g/ }))
  expect(screen.queryByText('Added to your basket.')).toBeNull()
  fireEvent.click(await addButton())
  await screen.findByText('Added to your basket.')

  expect(saved()).toEqual([
    { product_id: 3, size_g: 50, quantity: 1 },
    { product_id: 3, size_g: 250, quantity: 1 },
  ])
})

test('the saved order shows the size of each tea', async () => {
  store.saved = {
    lines: [
      { name: 'Sencha', size_g: 50, unit_price_czk: 95, quantity: 1 },
      { name: 'Sencha', size_g: 250, unit_price_czk: 390, quantity: 1 },
    ],
  }
  render(<App path="/orders/secret-token" />)

  expect(await screen.findByText('Sencha, 50 g')).toBeTruthy()
  expect(screen.getByText('Sencha, 250 g')).toBeTruthy()
})
