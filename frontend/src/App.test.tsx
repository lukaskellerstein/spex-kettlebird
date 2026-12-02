import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Product } from './api'
import { App } from './App'

const sencha: Product = {
  id: 3,
  name: 'Sencha',
  kind: 'green',
  text: 'A grassy green tea.',
  photo_url: '/photos/sencha.svg',
  size_g: 100,
  price_czk: 1170,
  in_stock: true,
}
const pot: Product = {
  id: 8,
  name: 'Clay Pot',
  kind: 'teaware',
  text: 'A plain pot.',
  photo_url: '/photos/pot.svg',
  size_g: null,
  price_czk: 890,
  in_stock: false,
}

function answer(status: number, body: unknown) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('the shop page shows the products grouped under their kind, in the order given', async () => {
  answer(200, {
    groups: [
      { kind: 'green', products: [sencha] },
      { kind: 'teaware', products: [pot] },
    ],
  })
  render(<App path="/" />)

  const headings = await screen.findAllByRole('heading', { level: 2 })
  expect(headings.map((h) => h.textContent)).toEqual(['Green tea', 'Teaware'])
  const green = screen.getByRole('region', { name: 'Green tea' })
  expect(within(green).getByText('Sencha')).toBeTruthy()
  expect(within(green).queryByText('Clay Pot')).toBeNull()
})

test('each listed product shows photo, name, short text, price in CZK and stock', async () => {
  answer(200, { groups: [{ kind: 'green', products: [sencha, { ...pot, kind: 'green' }] }] })
  render(<App path="/" />)

  const [tea, ware] = await screen.findAllByRole('listitem')
  expect(within(tea).getByRole('img').getAttribute('src')).toBe('/photos/sencha.svg')
  expect(within(tea).getByRole('link').getAttribute('href')).toBe('/products/3')
  expect(within(tea).getByText('Sencha')).toBeTruthy()
  expect(within(tea).getByText('A grassy green tea.')).toBeTruthy()
  expect(within(tea).getByText('1,170 CZK / 100 g')).toBeTruthy()
  expect(within(tea).getByText('In stock')).toBeTruthy()
  expect(within(ware).getByText('890 CZK')).toBeTruthy()
  expect(within(ware).getByText('Out of stock')).toBeTruthy()
})

test('the product page shows photo, text, price and stock status', async () => {
  const fetch = answer(200, sencha)
  render(<App path="/products/3" />)

  expect(await screen.findByRole('heading', { name: 'Sencha' })).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith('/api/products/3')
  expect(screen.getByRole('img').getAttribute('src')).toBe('/photos/sencha.svg')
  expect(screen.getByText('A grassy green tea.')).toBeTruthy()
  expect(screen.getByText('1,170 CZK / 100 g')).toBeTruthy()
  expect(screen.getByText('In stock')).toBeTruthy()
})

test('a product with no price shows no price and is out of stock', async () => {
  answer(200, { ...sencha, price_czk: null, in_stock: false })
  render(<App path="/products/3" />)

  expect(await screen.findByText('Out of stock')).toBeTruthy()
  expect(screen.queryByText(/CZK/)).toBeNull()
})

test('an unknown or hidden product shows a not-found page', async () => {
  answer(404, { detail: 'Product not found' })
  render(<App path="/products/999" />)

  expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy()
})

test.each(['/products/abc', '/products/0', '/nothing'])(
  'the address %s shows a not-found page',
  (path) => {
    const fetch = answer(200, sencha)
    render(<App path={path} />)

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
  },
)

test('a failing server shows an error, not an empty shop or a not-found page', async () => {
  answer(500, {})
  render(<App path="/" />)

  expect((await screen.findByRole('alert')).textContent).toContain('went wrong')
})
