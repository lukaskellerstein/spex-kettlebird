import { adminPage, csrfField } from './admin-pages.ts';
import { esc } from './html.ts';
import type { Order, OrderRow } from './orders.ts';
import type { Session } from './sessions.ts';
import { t } from './texts.ts';

/** The paid orders: new ones first, newest first, then the shipped ones (spec 004, A1). */
export function orderListPage(orders: OrderRow[], session: Session): string {
  const a = t.admin;
  const rows = orders
    .map(
      (o) =>
        `<tr class="order"><td><a href="/admin/orders/${esc(o.number)}">${esc(o.number)}</a></td><td>${esc(t.dateTime(o.paidAt))}</td><td>${esc(o.name)}</td><td class="money">${esc(t.price(o.total))}</td><td>${esc(o.shippedAt ? a.orderShipped : a.orderNew)}</td></tr>`,
    )
    .join('\n');
  const table = orders.length
    ? `<table class="basket"><thead><tr><th>${esc(a.orderNumberLabel)}</th><th>${esc(a.orderDate)}</th><th>${esc(a.customer)}</th><th class="money">${esc(a.orderTotal)}</th><th>${esc(a.state)}</th></tr></thead>
<tbody>
${rows}
</tbody></table>`
    : `<p>${esc(a.noOrders)}</p>`;
  return adminPage(a.orders, `<h2>${esc(a.orders)}</h2>\n${table}`, session);
}

/**
 * One paid order, from the copies kept in the order (spec 004, A2): each item with amount
 * and price, the shipping charge, the total, and the customer.
 */
export function orderPage(order: Order & { number: string; paidAt: string }, session: Session): string {
  const a = t.admin;
  const items = order.items
    .map(
      (i) =>
        `<tr class="item"><td>${esc(t.sizedName(i.name, i.grams))}</td><td>${i.quantity}</td><td class="money">${esc(t.price(i.price))}</td><td class="money">${esc(t.price(i.price * i.quantity))}</td></tr>`,
    )
    .join('\n');
  const sum = (cls: string, label: string, koruny: number) =>
    `<tr class="${cls}"><th colspan="3">${esc(label)}</th><td class="money">${esc(t.price(koruny))}</td></tr>`;
  const title = a.orderTitle(order.number);
  // A new order has the "shipped" button. A shipped one shows the date instead (spec 004, A3).
  const shipped = order.shippedAt
    ? `<p>${esc(a.orderShippedAt(t.dateTime(order.shippedAt)))}</p>`
    : `<form method="post" action="/admin/orders/${esc(order.number)}/shipped">${csrfField(session.csrf)}<button>${esc(a.markShipped)}</button></form>`;
  return adminPage(
    title,
    `<h2>${esc(title)}</h2>
<p>${esc(a.orderPaidAt(t.dateTime(order.paidAt)))}<br>${esc(a.orderState(order.shippedAt ? a.orderShipped : a.orderNew))}</p>
${shipped}
<table class="basket"><thead><tr><th>${esc(a.orderItems)}</th><th>${esc(a.orderAmount)}</th><th class="money">${esc(a.orderPrice)}</th><th class="money">${esc(a.orderLineTotal)}</th></tr></thead>
<tbody>
${items}
</tbody>
<tfoot>
${sum('subtotal', t.subtotal, order.subtotal)}
${sum('shipping', t.shipping, order.shipping)}
${sum('total', a.orderTotal, order.total)}
</tfoot></table>
<h3>${esc(a.customer)}</h3>
<address>${esc(order.name)}<br>${esc(order.street)}<br>${esc(order.postalCode)} ${esc(order.city)}<br><a href="mailto:${esc(order.email)}">${esc(order.email)}</a></address>
<p><a href="/admin/orders">${esc(a.backToOrders)}</a></p>`,
    session,
  );
}
