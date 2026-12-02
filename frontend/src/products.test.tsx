import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { goTo } from './navigate'
import type { OfficeProduct } from './OfficeProducts'

vi.mock('./navigate', () => ({ goTo: vi.fn() }))

const tea: OfficeProduct = {
  id: 3,
  name: 'Sencha',
  kind: 'green',
  text: 'Grassy.',
  photo_url: '/photos/sencha.svg',
  variants: [
    { size_g: 50, price_czk: null, stock: 0 },
    { size_g: 100, price_czk: 170, stock: 5 },
    { size_g: 250, price_czk: 390, stock: 2 },
  ],
  hidden: false,
}

const pot: OfficeProduct = {
  ...tea,
  id: 4,
  name: 'Pot',
  kind: 'teaware',
  variants: [{ size_g: null, price_czk: 900, stock: 1 }],
}

/** Answers "METHOD url" with its status and body, and keeps what was sent. */
function server(answers: Record<string, [number, unknown?]>) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const [status, body] = answers[`${init?.method ?? 'GET'} ${url}`] ?? [404, {}]
    return new Response(JSON.stringify(body ?? {}), { status })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.mocked(goTo).mockClear()
})

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const choose = (label: string | RegExp, file: File) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } })
const sent = (fetch: ReturnType<typeof server>) => {
  const call = fetch.mock.calls.find(([, init]) => init?.method)!
  return JSON.parse(String(call[1]!.body))
}

const png = new File(['pixels'], 'tea.png', { type: 'image/png' })
const gif = new File(['pixels'], 'tea.gif', { type: 'image/gif' })
const huge = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'tea.jpg', { type: 'image/jpeg' })

function fillNewProduct() {
  type('Name', 'Spring Dragon')
  type('Text', 'New.')
  type('Kind', 'oolong')
  type('Price of 100 g in CZK', '210')
  type('Stock of 100 g', '7')
}

/** The form of one size, or of teaware with ''. */
const form = (of: string) => within(screen.getByRole('form', { name: `Price and stock${of}` }))
const typeIn = (of: string, label: string, value: string) =>
  fireEvent.change(form(of).getByLabelText(label), { target: { value } })
const save = (of: string) =>
  fireEvent.click(form(of).getByRole('button', { name: `Save price and stock${of}` }))

test('an owner adds a tea with name, kind, text, photo, and price and stock of its sizes', async () => {
  const fetch = server({ 'POST /api/office/products': [201, tea] })
  render(<App path="/office/products/new" />)

  fillNewProduct()
  choose('Photo', png)
  press('Add product')

  await waitFor(() => expect(goTo).toHaveBeenCalledWith('/office/products'))
  expect(sent(fetch)).toEqual({
    name: 'Spring Dragon',
    kind: 'oolong',
    text: 'New.',
    photo: btoa('pixels'),
    variants: [
      { size_g: 50, price_czk: null, stock: 0 },
      { size_g: 100, price_czk: 210, stock: 7 },
      { size_g: 250, price_czk: null, stock: 0 },
    ],
  })
})

test('an owner adds teaware with one price and stock and no size', async () => {
  const fetch = server({ 'POST /api/office/products': [201, pot] })
  render(<App path="/office/products/new" />)

  type('Name', 'Pot')
  type('Text', 'Clay.')
  type('Kind', 'teaware')
  expect(screen.getByRole('main').textContent).not.toMatch(/\d g\b|size/i)
  type('Price in CZK', '900')
  type('Stock', '1')
  choose('Photo', png)
  press('Add product')

  await waitFor(() => expect(goTo).toHaveBeenCalledWith('/office/products'))
  expect(sent(fetch).variants).toEqual([{ size_g: null, price_czk: 900, stock: 1 }])
})

test.each([
  ['another file type', gif],
  ['a file over 5 MB', huge],
])('%s is refused before it is sent', async (_, file) => {
  const fetch = server({})
  render(<App path="/office/products/new" />)

  fillNewProduct()
  choose('Photo', file)
  press('Add product')

  expect((await screen.findByRole('alert')).textContent).toContain('JPEG, PNG or WebP')
  expect(fetch).not.toHaveBeenCalled()
})

test("the server's refusal of a photo is explained", async () => {
  server({ 'POST /api/office/products': [422, { detail: { reason: 'photo' } }] })
  render(<App path="/office/products/new" />)

  fillNewProduct()
  choose('Photo', png)
  press('Add product')

  expect((await screen.findByRole('alert')).textContent).toContain('JPEG, PNG or WebP')
  expect(goTo).not.toHaveBeenCalled()
})

test('an owner changes name and text and keeps the photo', async () => {
  const changed = { ...tea, name: 'Autumn Sencha', text: 'Roasted.' }
  const fetch = server({
    'GET /api/office/products/3': [200, tea],
    'PUT /api/office/products/3': [200, changed],
  })
  render(<App path="/office/products/3" />)
  await screen.findByRole('heading', { name: 'Sencha' })

  type('Name', 'Autumn Sencha')
  type('Text', 'Roasted.')
  press('Save')

  expect((await screen.findByRole('status')).textContent).toBe('Saved.')
  expect(screen.getByRole('heading', { name: 'Autumn Sencha' })).toBeTruthy()
  expect(sent(fetch)).toEqual({ name: 'Autumn Sencha', text: 'Roasted.', photo: null })
})

test('a new photo of the wrong type is not sent on change', async () => {
  const fetch = server({ 'GET /api/office/products/3': [200, tea] })
  render(<App path="/office/products/3" />)
  await screen.findByRole('heading', { name: 'Sencha' })

  choose(/New photo/, gif)
  press('Save')

  expect((await screen.findByRole('alert')).textContent).toContain('JPEG, PNG or WebP')
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('an owner sets price and stock for each of the three sizes', async () => {
  const fetch = server({
    'GET /api/office/products/3': [200, tea],
    'PUT /api/office/products/3/price-stock': [200, tea],
  })
  render(<App path="/office/products/3" />)
  await screen.findByRole('heading', { name: 'Sencha' })

  for (const size of [50, 100, 250]) {
    const of = ` of ${size} g`
    typeIn(of, 'Price in CZK', String(size * 2))
    save(of)
    await form(of).findByRole('status')
  }

  const bodies = fetch.mock.calls
    .filter(([, init]) => init?.method)
    .map(([, init]) => JSON.parse(String(init!.body)))
  expect(bodies).toEqual([
    { size_g: 50, price_czk: 100, stock: 0, seen_stock: 0 },
    { size_g: 100, price_czk: 200, stock: 5, seen_stock: 5 },
    { size_g: 250, price_czk: 500, stock: 2, seen_stock: 2 },
  ])
})

test('an emptied price is sent as no price', async () => {
  const fetch = server({
    'GET /api/office/products/3': [200, tea],
    'PUT /api/office/products/3/price-stock': [200, tea],
  })
  render(<App path="/office/products/3" />)
  await screen.findByRole('heading', { name: 'Price and stock of 100 g' })

  typeIn(' of 100 g', 'Price in CZK', '')
  save(' of 100 g')

  expect((await screen.findByRole('status')).textContent).toBe('Saved. 5 in stock.')
  expect(sent(fetch)).toEqual({ size_g: 100, price_czk: null, stock: 5, seen_stock: 5 })
})

test('teaware has one price and stock to edit and shows no size', async () => {
  const fetch = server({
    'GET /api/office/products/4': [200, pot],
    'PUT /api/office/products/4/price-stock': [200, pot],
  })
  render(<App path="/office/products/4" />)
  await screen.findByRole('heading', { name: 'Pot' })

  expect(screen.getAllByRole('button', { name: /Save price and stock/ })).toHaveLength(1)
  expect(screen.getByRole('main').textContent).not.toMatch(/\d g\b|size/i)
  typeIn('', 'Price in CZK', '950')
  save('')

  await screen.findByRole('status')
  expect(sent(fetch)).toEqual({ size_g: null, price_czk: 950, stock: 1, seen_stock: 1 })
})

test('when the stock changed meanwhile, the owner sees the new one and nothing is saved', async () => {
  server({
    'GET /api/office/products/3': [200, tea],
    'PUT /api/office/products/3/price-stock': [409, { detail: { reason: 'stock', stock: 3 } }],
  })
  render(<App path="/office/products/3" />)
  await screen.findByRole('heading', { name: 'Sencha' })

  typeIn(' of 100 g', 'Stock', '8')
  save(' of 100 g')

  expect((await screen.findByRole('alert')).textContent).toContain('is now 3')
  expect((form(' of 100 g').getByLabelText('Stock') as HTMLInputElement).value).toBe('3')
})

test('the list shows hidden products too, and an owner hides and shows one', async () => {
  const hidden = { ...pot, hidden: true }
  const fetch = server({
    'GET /api/office/products': [200, { products: [tea, hidden] }],
    'PUT /api/office/products/3/hidden': [200, { ...tea, hidden: true }],
    'PUT /api/office/products/4/hidden': [200, { ...pot, hidden: false }],
  })
  render(<App path="/office/products" />)
  expect((await screen.findByRole('link', { name: 'Pot' })).getAttribute('href')).toBe(
    '/office/products/4',
  )

  press('Hide Sencha')
  await screen.findByRole('button', { name: 'Show Sencha' })
  expect(sent(fetch)).toEqual({ hidden: true })

  press('Show Pot')
  await screen.findByRole('button', { name: 'Hide Pot' })
})

test('a change by an owner who is no longer signed in leads to sign in', async () => {
  server({
    'GET /api/office/products': [200, { products: [tea] }],
    'PUT /api/office/products/3/hidden': [401],
  })
  render(<App path="/office/products" />)

  fireEvent.click(await screen.findByRole('button', { name: 'Hide Sencha' }))

  await waitFor(() => expect(goTo).toHaveBeenCalledWith('/office/sign-in'))
})
