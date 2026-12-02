import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { goTo } from './navigate'
import type { OfficeOrder } from './OfficeOrders'

vi.mock('./navigate', () => ({ goTo: vi.fn() }))

const order: OfficeOrder = {
  number: 1001,
  status: 'paid',
  name: 'Jana Nováková',
  street: 'Dlouhá 12',
  city: 'Brno',
  postcode: '60200',
  email: 'jana@example.com',
  lines: [{ name: 'Sencha', size_g: 100, unit_price_czk: 170, quantity: 2 }],
  shipping_czk: 99,
  total_czk: 439,
  paid_at: '2026-12-01T10:00:00+00:00',
  shipped_at: null,
}

/** Answers each url with its status and body, and keeps what was sent. */
function server(answers: Record<string, [number, unknown?]>) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    void init
    const [status, body] = answers[url] ?? [404, {}]
    return new Response(status === 204 ? null : JSON.stringify(body ?? {}), { status })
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
const sent = (fetch: ReturnType<typeof server>) => JSON.parse(String(fetch.mock.calls[0][1]!.body))

test('an owner signs in and is taken to the new orders', async () => {
  const fetch = server({ '/api/office/sign-in': [204] })
  render(<App path="/office/sign-in" />)

  type('Email', 'eva@example.com')
  type('Password', 'a long green password')
  press('Sign in')

  await waitFor(() => expect(goTo).toHaveBeenCalledWith('/office'))
  expect(sent(fetch)).toEqual({ email: 'eva@example.com', password: 'a long green password' })
})

test('a refused sign-in says so and stays', async () => {
  server({ '/api/office/sign-in': [401] })
  render(<App path="/office/sign-in" />)

  type('Email', 'eva@example.com')
  type('Password', 'wrong')
  press('Sign in')

  expect((await screen.findByRole('alert')).textContent).toBe('Wrong email or password.')
  expect(goTo).not.toHaveBeenCalled()
})

test.each([
  [403, 'Setup refused'],
  [409, 'already set your password'],
  [422, '12 to 200 characters'],
])('first setup explains a %i refusal', async (status, words) => {
  const fetch = server({ '/api/office/setup': [status] })
  render(<App path="/office/setup" />)

  type('Email', 'eva@example.com')
  type('Setup code', 'code')
  type(/New password/, 'a long green password')
  press('Set password')

  expect((await screen.findByRole('alert')).textContent).toContain(words)
  expect(sent(fetch)).toEqual({
    email: 'eva@example.com',
    code: 'code',
    password: 'a long green password',
  })
})

test.each(['/office', '/office/orders/1001'])(
  'the page %s sends a visitor who is not signed in to sign in',
  async (path) => {
    server({ '/api/office/orders': [401], '/api/office/orders/1001': [401] })
    render(<App path={path} />)

    await waitFor(() => expect(goTo).toHaveBeenCalledWith('/office/sign-in'))
  },
)

test('the new orders are listed with a link to each', async () => {
  server({
    '/api/office/orders': [
      200,
      { orders: [{ number: 1001, name: order.name, paid_at: order.paid_at, total_czk: 439 }] },
    ],
  })
  render(<App path="/office/" />)

  const link = await screen.findByRole('link', { name: 'Order 1001' })
  expect(link.getAttribute('href')).toBe('/office/orders/1001')
  expect(screen.getByText(order.name)).toBeTruthy()
  expect(screen.getByText('439 CZK')).toBeTruthy()
})

test('an order shows the customer, the address, the lines, shipping and total', async () => {
  server({ '/api/office/orders/1001': [200, order] })
  render(<App path="/office/orders/1001" />)

  await screen.findByRole('heading', { name: 'Order 1001' })
  const address = document.querySelector('address')!.textContent
  for (const part of [order.name, order.street, '602 00 Brno', order.email]) {
    expect(address).toContain(part)
  }
  expect(screen.getByText('Sencha, 100 g')).toBeTruthy()
  expect(screen.getByText('2 × 170 CZK')).toBeTruthy()
  expect(screen.getByText('99 CZK')).toBeTruthy()
  expect(screen.getByText('439 CZK')).toBeTruthy()
})

test('marking an order as shipped shows the time and takes the button away', async () => {
  const shipped = { ...order, status: 'shipped', shipped_at: '2026-12-02T09:30:00+00:00' }
  server({
    '/api/office/orders/1001': [200, order],
    '/api/office/orders/1001/shipped': [200, shipped],
  })
  render(<App path="/office/orders/1001" />)

  fireEvent.click(await screen.findByRole('button', { name: 'Mark as shipped' }))

  expect((await screen.findByRole('status')).textContent).toMatch(/^Shipped .*2026/)
  expect(screen.queryByRole('button', { name: 'Mark as shipped' })).toBeNull()
})

test('an owner signs out', async () => {
  const fetch = server({
    '/api/office/orders': [200, { orders: [] }],
    '/api/office/sign-out': [204],
  })
  render(<App path="/office" />)

  fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))

  await waitFor(() => expect(goTo).toHaveBeenCalledWith('/office/sign-in'))
  expect(fetch).toHaveBeenCalledWith('/api/office/sign-out', expect.anything())
})

test('an order shows no size for teaware', async () => {
  const pot = { name: 'Clay Pot', size_g: null, unit_price_czk: 890, quantity: 1 }
  server({ '/api/office/orders/1001': [200, { ...order, lines: [pot] }] })
  render(<App path="/office/orders/1001" />)

  expect(await screen.findByText('Clay Pot')).toBeTruthy()
})
