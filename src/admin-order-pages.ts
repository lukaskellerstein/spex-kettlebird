import { adminPage } from './admin-pages.ts';
import { esc } from './html.ts';
import type { OrderRow } from './orders.ts';
import type { Session } from './sessions.ts';
import { t } from './texts.ts';

/** The paid orders: new ones first, newest first, then the shipped ones (spec 004, A1). */
export function orderListPage(orders: OrderRow[], session: Session): string {
  const a = t.admin;
  const rows = orders
    .map(
      (o) =>
        `<tr class="order"><td>${esc(o.number)}</td><td>${esc(t.dateTime(o.paidAt))}</td><td>${esc(o.name)}</td><td class="money">${esc(t.price(o.total))}</td><td>${esc(o.shippedAt ? a.orderShipped : a.orderNew)}</td></tr>`,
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
