/** The back office for a signed-in owner: the new orders and one order. */
import { useState } from 'react'
import { postJson, useLoaded, type Order } from './api'
import { goTo } from './navigate'
import { czk, Waiting } from './parts'
import { lineName, Totals } from './quote'

export interface NewOrder {
  number: number
  paid_at: string
  name: string
  total_czk: number
}

export interface OfficeOrder {
  number: number
  status: 'paid' | 'shipped'
  name: string
  street: string
  city: string
  postcode: string
  email: string
  lines: Order['lines']
  shipping_czk: number
  total_czk: number
  paid_at: string
  shipped_at: string | null
}

const when = (time: string) =>
  new Date(time).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

export function OfficeNav() {
  return (
    <nav className="office-nav">
      <a href="/office">New orders</a>
      <a href="/office/products">Products</a>
      <SignOut />
    </nav>
  )
}

function SignOut() {
  const [failed, setFailed] = useState(false)

  async function signOut() {
    setFailed(false)
    try {
      const response = await postJson('/api/office/sign-out', {})
      // 401: already signed out.
      if (response.ok || response.status === 401) return goTo('/office/sign-in')
    } catch {
      // Said below.
    }
    setFailed(true)
  }

  return (
    <p>
      <button type="button" onClick={() => void signOut()}>
        Sign out
      </button>
      {failed && <span role="alert"> You are still signed in. Please try again.</span>}
    </p>
  )
}

export function NewOrdersPage() {
  const loaded = useLoaded<{ orders: NewOrder[] }>('/api/office/orders')
  if (loaded.state !== 'ready') return <Waiting state={loaded.state} />
  const { orders } = loaded.data
  return (
    <>
      <OfficeNav />
      <h1>New orders</h1>
      {orders.length === 0 ? (
        <p>No paid orders are waiting to be shipped.</p>
      ) : (
        <ul className="lines">
          {orders.map((order) => (
            <li key={order.number}>
              <a href={`/office/orders/${order.number}`}>Order {order.number}</a>
              <span>{order.name}</span>
              <span>paid {when(order.paid_at)}</span>
              <strong>{czk(order.total_czk)}</strong>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function OrderDetail({ loaded }: { loaded: OfficeOrder }) {
  const [order, setOrder] = useState(loaded)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function markShipped() {
    setSending(true)
    setFailed(false)
    try {
      const response = await postJson(`/api/office/orders/${order.number}/shipped`, {})
      if (response.status === 401) return goTo('/office/sign-in')
      if (response.ok) setOrder((await response.json()) as OfficeOrder)
      else setFailed(true)
    } catch {
      setFailed(true)
    }
    setSending(false)
  }

  return (
    <>
      <OfficeNav />
      <h1>Order {order.number}</h1>
      <p>Paid {when(order.paid_at)}</p>
      {order.shipped_at ? (
        <p role="status">Shipped {when(order.shipped_at)}</p>
      ) : (
        <p>
          <button type="button" disabled={sending} onClick={() => void markShipped()}>
            Mark as shipped
          </button>
        </p>
      )}
      {failed && <p role="alert">The order was not marked. Please try again.</p>}
      <h2>Ship to</h2>
      <address>
        {order.name}
        <br />
        {order.street}
        <br />
        {order.postcode.slice(0, 3)} {order.postcode.slice(3)} {order.city}
        <br />
        <a href={`mailto:${order.email}`}>{order.email}</a>
      </address>
      <h2>Goods</h2>
      <ul className="lines">
        {order.lines.map((line, index) => (
          <li key={index}>
            <span>{lineName(line)}</span>
            <span>
              {line.quantity} × {czk(line.unit_price_czk)}
            </span>
            <strong>{czk(line.quantity * line.unit_price_czk)}</strong>
          </li>
        ))}
      </ul>
      <Totals {...order} />
    </>
  )
}

export function OfficeOrderPage({ number }: { number: string }) {
  const order = useLoaded<OfficeOrder>(`/api/office/orders/${number}`)
  if (order.state !== 'ready') return <Waiting state={order.state} />
  return <OrderDetail loaded={order.data} />
}
