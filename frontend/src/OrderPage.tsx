import { useEffect } from 'react'
import { useLoaded, type Order } from './api'
import { basketPaid, useBasket } from './basket'
import { czk, Waiting } from './parts'
import { lineName, Totals } from './quote'

const STATUS: Record<Order['status'], string> = {
  awaiting_payment:
    'Your order is saved and awaiting payment. Pay within 30 minutes of ordering, or it is cancelled.',
  paid: 'Thank you. Your order is paid.',
  payment_failed:
    'The payment did not happen, so this order is closed and its goods are no longer reserved.',
  shipped: 'Your order has been shipped.',
}

export function OrderSummary({ order, token }: { order: Order; token: string }) {
  const basket = useBasket()
  const paid = order.status === 'paid' || order.status === 'shipped'
  useEffect(() => {
    if (paid) basketPaid(token)
  }, [paid, token])

  return (
    <>
      <h1>Order {order.number}</h1>
      <p>{STATUS[order.status]}</p>
      {order.status === 'payment_failed' && basket.length > 0 && (
        <p>
          Your basket is kept. <a href="/basket">Go to your basket</a> to order again.
        </p>
      )}
      {order.payment_url && (
        <p>
          <a href={order.payment_url}>Pay now</a>
        </p>
      )}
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

export function OrderPage({ token }: { token: string }) {
  const order = useLoaded<Order>(`/api/orders/${token}`)
  if (order.state !== 'ready') return <Waiting state={order.state} />
  return <OrderSummary order={order.data} token={token} />
}
