import { useLoaded, type Order } from './api'
import { czk, Waiting } from './parts'
import { lineName, Totals } from './quote'

const STATUS: Record<Order['status'], string> = {
  awaiting_payment: 'Your order is saved and awaiting payment. Paying online is not open yet.',
  paid: 'Your order is paid.',
  payment_failed: 'This order was not paid and is closed.',
  shipped: 'Your order has been shipped.',
}

export function OrderSummary({ order }: { order: Order }) {
  return (
    <>
      <h1>Order {order.number}</h1>
      <p>{STATUS[order.status]}</p>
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
  return <OrderSummary order={order.data} />
}
